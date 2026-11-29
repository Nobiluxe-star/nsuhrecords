'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { getCurrentAcademicYear } from '../../lib/academicYear';
import { toast } from 'react-hot-toast';
import { getTeacherLockStatus } from '../../lib/markLockService';
import { db } from '../../lib/db';
import { syncOfflineQueueToSupabase, downloadFullSchoolData } from '../../lib/offlineSync';
import {
  playTimetableUpdateSound,
  buildScheduleChangeMessage,
  requestAlertPermission,
  showSystemAlertNotification,
} from '../../lib/notifyTeacherUpdate';

import { 
  GENERAL_LOWER_CLASSES,
  GENERAL_SERIES_CATALOG, 
  COMMERCIAL_TRADE_SERIES,
  TECHNICAL_COMMERCIAL_CATALOG,
  TECHNICAL_INDUSTRIAL_CATALOG,
  INDUSTRIAL_TRADE_SERIES,
} from '../admin-dashboard/page';

const FORMULA_LIBRARY = {
  math: [
    { label: 'Fraction', symbol: '$$\\frac{a}{b}$$' },
    { label: 'Square Root', symbol: '$$\\sqrt{x}$$' },
    { label: 'Exponent', symbol: '$$x^n$$' },
    { label: 'Subscript', symbol: '$$x_i$$' },
    { label: 'Integral', symbol: '$$\\int_{a}^{b} x \\, dx$$' },
    { label: 'Summation', symbol: '$$\\sum_{i=1}^{n} x_i$$' },
    { label: 'Quadratic', symbol: '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$' },
    { label: 'Pi / Theta', symbol: '$$\\pi, \\theta, \\alpha, \\beta$$' }
  ],
  physics: [
    { label: 'Newton 2nd Law', symbol: '$$F = m \\cdot a$$' },
    { label: 'Kinematics', symbol: '$$v = u + at$$' },
    { label: 'Work / Energy', symbol: '$$W = F \\cdot d \\cdot \\cos(\\theta)$$' },
    { label: 'Kinetic Energy', symbol: '$$E_k = \\frac{1}{2} m v^2$$' },
    { label: 'Ohm\'s Law', symbol: '$$V = I \\cdot R$$' },
    { label: 'Power', symbol: '$$P = I^2 \\cdot R = \\frac{V^2}{R}$$' }
  ],
  chemistry: [
    { label: 'Reaction Arrow', symbol: '$$\\rightarrow$$' },
    { label: 'Equilibrium', symbol: '$$\\rightleftharpoons$$' },
    { label: 'Concentration', symbol: '$$C = \\frac{n}{V}$$' },
    { label: 'Ideal Gas', symbol: '$$P V = n R T$$' },
    { label: 'pH Formula', symbol: '$$\\text{pH} = -\\log[H^+]$$' }
  ],
  electrical: [
    { label: 'AC Impedance', symbol: '$$Z = \\sqrt{R^2 + (X_L - X_C)^2}$$' },
    { label: 'Transformer Ratio', symbol: '$$\\frac{V_p}{V_s} = \\frac{N_p}{N_s} = \\frac{I_s}{I_p}$$' },
    { label: 'Apparent Power', symbol: '$$S = V \\cdot I \\quad \\text{(VA)}$$' },
    { label: 'Frequency', symbol: '$$f = \\frac{1}{2\\pi \\sqrt{L C}}$$' }
  ],
  mechanical: [
    { label: 'Torque', symbol: '$$\\tau = r \\cdot F \\cdot \\sin(\\theta)$$' },
    { label: 'Stress (Sigma)', symbol: '$$\\sigma = \\frac{F}{A}$$' },
    { label: 'Strain (Epsilon)', symbol: '$$\\epsilon = \\frac{\\Delta L}{L_0}$$' },
    { label: 'Gear Ratio', symbol: '$$i = \\frac{Z_2}{Z_1} = \\frac{N_1}{N_2}$$' }
  ],
  building_construction: [
    { label: 'Bending Moment', symbol: '$$M_{max} = \\frac{w \\cdot L^2}{8}$$' },
    { label: 'Concrete Mix Ratio', symbol: '$$1 : 2 : 4 \\quad \\text{(Cement : Sand : Aggregate)}$$' },
    { label: 'Slenderness Ratio', symbol: '$$\\lambda = \\frac{L_{eff}}{r}$$' }
  ]
};

const RenderFormattedLogContent = ({ content, mediaUrls }) => {
  if (!content) return null;

  const parts = content.split(/(\$\$[\s\S]*?\$\$|\$[^$]+\$)/g);

  return (
    <div className="space-y-1.5">
      <div className="whitespace-pre-wrap word-break-break-word leading-relaxed font-mono text-[11px] text-gray-800">
        {parts.map((part, i) => {
          if (part.startsWith('$$') && part.endsWith('$$')) {
            return (
              <div key={i} className="my-1.5 p-2 bg-emerald-950/10 rounded border border-emerald-500/20 text-center font-bold text-emerald-950 overflow-x-auto text-[11px]">
                {part.slice(2, -2)}
              </div>
            );
          } else if (part.startsWith('$') && part.endsWith('$')) {
            return (
              <span key={i} className="px-1 py-0.5 bg-emerald-100 text-emerald-900 font-semibold rounded italic text-[11px]">
                {part.slice(1, -1)}
              </span>
            );
          }
          return <span key={i}>{part}</span>;
        })}
      </div>

      {mediaUrls && mediaUrls.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {mediaUrls.map((url, imgIdx) => (
            <img key={imgIdx} src={url} alt="Whiteboard Snapshot" className="w-12 h-12 object-cover rounded border border-gray-300 shadow-sm cursor-pointer hover:opacity-80" />
          ))}
        </div>
      )}
    </div>
  );
};

export default function TeacherDashboardPage() {
  // All state hooks declared upfront at the root of component
  const latestSchedulesRef = useRef(null);
  const [teacherProfile, setTeacherProfile] = useState({
    school_id: '',
    id: '',
    name: '',
    email: '',
    phone: '',
    residence: '',
    section: '',
    subjects: [],
    schedules: {}
  });

  const currentAcademicYear = getCurrentAcademicYear();
  const [schoolDetails, setSchoolDetails] = useState(null);
  const [selectedSubjectForAction, setSelectedSubjectForAction] = useState('');
  const [selectedSectionForAction, setSelectedSectionForAction] = useState('General');
  const [selectedClassForAction, setSelectedClassForAction] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [navigationHistory, setNavigationHistory] = useState(['overview']);
  const [currentTime, setCurrentTime] = useState(null);
  const [isLoadingStudents, setIsLoadingStudents] = useState(false);
  const [selectedClassLog, setSelectedClassLog] = useState(null);
  const [lessonContent, setLessonContent] = useState('');
  const [editingLogId, setEditingLogId] = useState(null);
  const [selectedTrade, setSelectedTrade] = useState('ALL');
  const [successBanner, setSuccessBanner] = useState(null);
  const [databaseTrades, setDatabaseTrades] = useState([]);
  const [isMarkEntryAuthorized, setIsMarkEntryAuthorized] = useState(true);
  const [lessonTitle, setLessonTitle] = useState('');
  const [learningOutcome, setLearningOutcome] = useState('');
  const [homeworkProject, setHomeworkProject] = useState('');
  const [schoolName, setSchoolName] = useState('Assigned School');
  const [selectedTerm, setSelectedTerm] = useState('Term 1');
  const [selectedSection, setSelectedSection] = useState('General');
  const [lessonText, setLessonText] = useState('');
  const [isSavingLog, setIsSavingLog] = useState(false);
  const [logsList, setLogsList] = useState([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [isMarksLocked, setIsMarksLocked] = useState(false);
  const [notesAndTests, setNotesAndTests] = useState([]);
  const [selectedDocType, setSelectedDocType] = useState('note');
  const [activeDocIndex, setActiveDocIndex] = useState(0);
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [selectedFormulaCategory, setSelectedFormulaCategory] = useState('math');
  const [activeDrawingTool, setActiveDrawingTool] = useState('select');
  const [frenchAccentMode, setFrenchAccentMode] = useState(false);
  const [canvasShapes, setCanvasShapes] = useState([]);
  const [selectedShapeId, setSelectedShapeId] = useState(null);
  const [isSavingLocal, setIsSavingLocal] = useState(false);
  const [classStudents, setClassStudents] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState({});
  const [marksRecords, setMarksRecords] = useState({});
  const [liveScheduleAlert, setLiveScheduleAlert] = useState(null);
  const [selectedMockExamType, setSelectedMockExamType] = useState('PRE_MOCK'); // 'PRE_MOCK' | 'MOCK'
  const [mockMarksRecords, setMockMarksRecords] = useState({});
  const [isLoadingMockMarks, setIsLoadingMockMarks] = useState(false);
  const [mockSuccessBanner, setMockSuccessBanner] = useState(null);
  useEffect(() => {
    if (!mockSuccessBanner) return;
    const timer = setTimeout(() => setMockSuccessBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [mockSuccessBanner]);
useEffect(() => {
    if (!successBanner) return;
    const timer = setTimeout(() => setSuccessBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [successBanner]);
  const [schoolCoeffRows, setSchoolCoeffRows] = useState([]);
  const [allSchoolTeachers, setAllSchoolTeachers] = useState([]);
  useEffect(() => {
    const activeSchoolId = (typeof window !== 'undefined' && localStorage.getItem('active_school_id')) || teacherProfile?.school_id;
    if (!activeSchoolId) return;
    let cancelled = false;
    Promise.all([
      supabase.from('class_coefficients').select('section, classLevel, trades_series, subject_coefficients').eq('school_id', activeSchoolId),
      supabase.from('teachers').select('schedules, subjects').eq('school_id', activeSchoolId)
    ]).then(([coeffRes, teachRes]) => {
      if (cancelled) return;
      if (!coeffRes.error && Array.isArray(coeffRes.data)) setSchoolCoeffRows(coeffRes.data);
      if (!teachRes.error && Array.isArray(teachRes.data)) setAllSchoolTeachers(teachRes.data);
    });
    return () => { cancelled = true; };
  }, [teacherProfile?.school_id]);
  const [currentQuote, setCurrentQuote] = useState({
    quote: "Education is the most powerful weapon which you can use to change the world.",
    author: "Nelson Mandela"
  });

  const canvasRef = useRef(null);
  const [isMounted, setIsMounted] = useState(false);
  const [savedLocalDocs, setSavedLocalDocs] = useState([]);
  const [showCanvas, setShowCanvas] = useState(false);
  const [isSyncingToSupabase, setIsSyncingToSupabase] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState('');
  const [isDrawing, setIsDrawing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
const [isRefreshing, setIsRefreshing] = useState(false);

  const handleManualRefresh = async () => {
    const activeSchoolId = typeof window !== 'undefined' ? localStorage.getItem('active_school_id') : null;
    const teacherId = typeof window !== 'undefined' ? (localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id')) : null;
    if (!activeSchoolId || !teacherId) return;

    setIsRefreshing(true);
    try {
      const [{ data: freshTeacher }, { data: freshSchool }] = await Promise.all([
        supabase
          .from('teachers')
          .select('*')
          .eq('teacher_id', teacherId)
          .eq('school_id', activeSchoolId)
          .maybeSingle(),
        supabase
          .from('school_details')
          .select('*')
          .eq('school_id', activeSchoolId)
          .maybeSingle(),
      ]);

      if (freshTeacher) {
        const normalizedTeacher = {
          ...freshTeacher,
          subjects: freshTeacher.subjects || Object.keys(freshTeacher.schedules || {}),
          schedules: freshTeacher.schedules || {},
        };
        setTeacherProfile(normalizedTeacher);
        setIsMarkEntryAuthorized(!freshTeacher.is_marks_locked);
        localStorage.setItem(`teacher_profile_cache_${activeSchoolId}_${teacherId}`, JSON.stringify(normalizedTeacher));
      }

      if (freshSchool) {
        setSchoolDetails(freshSchool);
        const resolvedName = freshSchool.name || freshSchool.school_name || 'Assigned School';
        setSchoolName(resolvedName);
        localStorage.setItem(`active_school_name_${activeSchoolId}`, resolvedName);
      }

      await downloadFullSchoolData(activeSchoolId);
      await syncOfflineQueueToSupabase();
      toast.success('Dashboard synced with latest school updates!');
    } catch (err) {
      toast.error('Unable to refresh right now. Check connection.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleTeacherLogout = () => {
    if (typeof window !== 'undefined') {
      const activeSchoolId = localStorage.getItem('active_school_id');
      const teacherId = localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id');
      if (activeSchoolId && teacherId) {
        localStorage.removeItem(`teacher_profile_cache_${activeSchoolId}_${teacherId}`);
      }
      localStorage.removeItem('active_teacher_id');
      localStorage.removeItem('teacher_id');
      localStorage.removeItem('teacher_session');
      window.location.href = '/';
    }
  };
  const [submissionStatus, setSubmissionStatus] = useState({
    attendanceSubmitted: false,
    marksSubmitted: false,
    lastUpdated: null
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setSchoolName(localStorage.getItem('active_school_name') || 'Assigned School');
      setIsOnline(navigator.onLine);
    }
  }, []);

  // Auto-sync pending offline attendance records when back online
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      await syncOfflineQueueToSupabase();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Fetch unique enrolled trades/series directly from Supabase
  useEffect(() => {
    const fetchEnrolledTradesFromSupabase = async () => {
      const activeSchoolId = typeof window !== 'undefined' ? localStorage.getItem('active_school_id') : null;
      const schoolIdToUse = activeSchoolId || teacherProfile?.school_id;
      
      if (!schoolIdToUse || !selectedClassForAction) {
        setDatabaseTrades([]);
        return;
      }

      const currentTeacherId = teacherProfile?.teacher_id || teacherProfile?.id || (typeof window !== 'undefined' ? (localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id')) : null);
      if (schoolIdToUse && currentTeacherId) {
        try {
          const isLocked = await getTeacherLockStatus(currentTeacherId, schoolIdToUse);
          setIsMarkEntryAuthorized(!isLocked);
        } catch (lockErr) {
          console.warn('Notice: Unable to check lock status online, retaining current state:', lockErr?.message || lockErr);
        }
      }
      
      if (Array.isArray(GENERAL_LOWER_CLASSES) && GENERAL_LOWER_CLASSES.includes(selectedClassForAction)) {
        setDatabaseTrades(['N/A']);
        return;
      }

      try {
        const { data, error } = await supabase
          .from('students')
          .select('trades_series')
          .eq('school_id', schoolIdToUse)
          .eq('classLevel', selectedClassForAction.trim());

        if (error) throw error;

        if (data && data.length > 0) {
          const uniqueTrades = Array.from(
            new Set(
              data
                .map(s => s.trades_series)
                .filter(t => t && t.trim() !== '' && t !== 'N/A')
            )
          );
          setDatabaseTrades(uniqueTrades);
        } else {
          setDatabaseTrades([]);
        }
      } catch (err) {
        console.warn('Error fetching enrolled trades from Supabase:', err.message || err);
        setDatabaseTrades([]);
      }
    };

    fetchEnrolledTradesFromSupabase();
  }, [selectedClassForAction, teacherProfile?.school_id]);

  const checkIsLogLocked = (createdAt) => {
    if (!createdAt) return false;
    const createdTime = new Date(createdAt).getTime();
    const currTime = Date.now();
    return (currTime - createdTime) / (1000 * 60 * 60) >= 24;
  };

  const assignedClassesForSubject = useMemo(() => {
    if (!teacherProfile?.schedules || !selectedSubjectForAction) return [];
    const subjectSchedules = teacherProfile.schedules[selectedSubjectForAction] || [];
    const classes = new Set();
    subjectSchedules.forEach((item) => {
      if (item.className) {
        classes.add(item.className);
      }
    });
    return Array.from(classes);
  }, [teacherProfile, selectedSubjectForAction]);

  const assignedTradesForClass = useMemo(() => {
    if (!selectedClassForAction) return [];

    if (Array.isArray(GENERAL_LOWER_CLASSES) && GENERAL_LOWER_CLASSES.includes(selectedClassForAction)) {
      return ['N/A'];
    }

    const className = selectedClassForAction.toLowerCase();
   if (className.includes('comm') || className.includes('stt') || className.includes('account')) {
      return COMMERCIAL_TRADE_SERIES || TECHNICAL_COMMERCIAL_CATALOG || [];
    }

    if (className.includes('industrial') || className.includes('tech') || className.includes('ind')) {
      return INDUSTRIAL_TRADE_SERIES || TECHNICAL_INDUSTRIAL_SERIES || TECHNICAL_INDUSTRIAL_CATALOG || [];
    }
    if (className.includes('sixth') || className.includes('form') || className.includes('l6') || className.includes('u6')) {
      if (!GENERAL_SERIES_CATALOG) return [];

      const rawArts = GENERAL_SERIES_CATALOG.ARTS || [];
      const rawScience = GENERAL_SERIES_CATALOG.SCIENCE || [];

      if (selectedSubjectForAction && GENERAL_SERIES_CATALOG.series) {
        const matchingArts = (GENERAL_SERIES_CATALOG.series.ARTS || [])
          .filter(s => s.subjects && s.subjects.includes(selectedSubjectForAction))
          .map(s => s.code);

        const matchingScience = (GENERAL_SERIES_CATALOG.series.SCIENCE || [])
          .filter(s => s.subjects && s.subjects.includes(selectedSubjectForAction))
          .map(s => s.code);

        const filtered = [...matchingArts, ...matchingScience];
        if (filtered.length > 0) return filtered;
      }

      return [...rawArts, ...rawScience];
    }

    const rawArts = GENERAL_SERIES_CATALOG?.ARTS || [];
    const rawScience = GENERAL_SERIES_CATALOG?.SCIENCE || [];
    return [...rawArts, ...rawScience];
  }, [selectedClassForAction, selectedSubjectForAction]);

  const assignedSectionsForSubject = useMemo(() => {
    if (!teacherProfile?.schedules || !selectedSubjectForAction) return [];
    const subjectsSchedules = teacherProfile.schedules[selectedSubjectForAction] || [];
    const sectionsSet = new Set();
    subjectsSchedules.forEach((item) => {
      const sectionValue = item.section || item.schoolSection || item.sectionName;
      if (sectionValue) sectionsSet.add(sectionValue);
    });
    if (sectionsSet.size === 0) {
      return ['General Education', 'Technical Commercial (STT)', 'Technical Industrial (IND)'];
    }
    return Array.from(sectionsSet);
  }, [teacherProfile, selectedSubjectForAction]);

const isExamClassName = useCallback((rawClass) => {
    const c = String(rawClass || '').trim().toLowerCase();
    if (!c) return false;

    // Exclude General Education Lower Sixth (L6A / L6S)
    if (/(lower\s*sixth|l6)/.test(c) && !/(com|ind)/.test(c)) return false;

    // Exact 12 allowed examination classes:
    // General: F5A, F5B, U6A, U6S
    // Industrial: Y4Ind, Y5Ind, L6Ind, U6Ind
    // Commercial: F4Com, F5Com, L6Com, U6Com
    return (
      /(form\s*5\s*a|f5a|form\s*5\s*b|f5b|upper\s*sixth\s*arts|u6a|upper\s*sixth\s*science|u6s)/.test(c) ||
      /(fourth\s*year\s*industrial|y4ind|fifth\s*year\s*industrial|y5ind|lower\s*sixth\s*industrial|l6ind|upper\s*sixth\s*industrial|u6ind)/.test(c) ||
      /(form\s*four\s*commercial|f4com|form\s*five\s*commercial|f5com|lower\s*sixth\s*commercial|l6com|upper\s*sixth\s*commercial|u6com)/.test(c)
    );
  }, []);

  const assignedExamClasses = useMemo(() => {
    if (!teacherProfile?.schedules) return [];
    const matches = new Set();
    Object.values(teacherProfile.schedules).forEach((slots) => {
      (Array.isArray(slots) ? slots : []).forEach((slot) => {
        const cls = slot?.className || slot?.classLevel;
        if (cls && isExamClassName(cls)) matches.add(cls.trim());
      });
    });
    return Array.from(matches);
  }, [teacherProfile?.schedules, isExamClassName]);

  const examClassesForSelectedSubject = useMemo(() => {
    const matches = new Set(
      (assignedClassesForSubject || []).filter((cls) => isExamClassName(cls))
    );
    const targetSub = (selectedSubjectForAction || '').trim().toLowerCase();

    // Include sibling examination classes if the same subject is configured in school class_coefficients
    (schoolCoeffRows || []).forEach((row) => {
      let subs = row.subject_coefficients;
      if (typeof subs === 'string') {
        try { subs = JSON.parse(subs); } catch (_) { subs = []; }
      }
      if (!Array.isArray(subs)) return;
      const offered = subs.some(
        (s) => String(s?.name || s?.subject_name || '').trim().toLowerCase() === targetSub
      );
      if (offered && row.classLevel && isExamClassName(row.classLevel)) {
        matches.add(row.classLevel.trim());
      }
    });

    const list = Array.from(matches);
    const u6General = list.filter((c) => /(upper\s*sixth\s*(arts|science)|u6[as])/i.test(c));
    if (u6General.length > 1) {
      return [`Both (${u6General.join(' + ')})`, ...list];
    }
    return list;
  }, [assignedClassesForSubject, selectedSubjectForAction, schoolCoeffRows, isExamClassName]);

 useEffect(() => {
    if (activeTab === 'mock_grades' && examClassesForSelectedSubject.length > 0) {
      if (!examClassesForSelectedSubject.includes(selectedClassForAction)) {
        setSelectedClassForAction(examClassesForSelectedSubject[0]);
      }
    }
  }, [activeTab, examClassesForSelectedSubject, selectedClassForAction]);

  const getCameroonLetterGrade = (score100) => {
    const n = parseFloat(score100);
    if (isNaN(n)) return '-';
    if (n >= 80) return 'A';
    if (n >= 70) return 'B';
    if (n >= 60) return 'C';
    if (n >= 50) return 'D';
    if (n >= 40) return 'E';
    return 'U';
  };

  const resolveSectionForClass = (cls) => {
    const c = String(cls || '').toLowerCase();
    if (c.includes('com') || c.includes('stt') || c.includes('account')) return 'Commercial';
    if (c.includes('ind') || c.includes('tech') || c.includes('y4') || c.includes('y5')) return 'Industrial';
    return 'General';
  };
const resolveTargetClasses = (sel) =>
  sel?.startsWith('Both (') ? sel.slice(6, -1).split(' + ').map((s) => s.trim()) : [String(sel || '').trim()];
  useEffect(() => {
    let cancelled = false;
    const fetchMockMarks = async () => {
      if (activeTab !== 'mock_grades') return;
      const activeSchoolId = localStorage.getItem('active_school_id') || teacherProfile?.school_id;
      if (!activeSchoolId || !selectedClassForAction || !selectedSubjectForAction || !classStudents.length) {
        setMockMarksRecords({});
        return;
      }

      setIsLoadingMockMarks(true);
      try {
        const studentIds = classStudents.map((s) => s.id);
        const { data, error } = await supabase
          .from('mockmarks')
          .select('*')
          .eq('school_id', activeSchoolId)
          .eq('academic_year', getCurrentAcademicYear())
          .eq('exam_type', selectedMockExamType)
          .in('classLevel', resolveTargetClasses(selectedClassForAction))
          .in('student_id', studentIds);

        if (error) {
          console.warn('Notice loading mockmarks:', error.message);
          return;
        }
        if (cancelled) return;

        const map = {};
        (data || []).forEach((row) => {
          if (row.subject_name?.trim().toLowerCase() === selectedSubjectForAction.trim().toLowerCase()) {
            map[row.student_id] = row.mark_100 !== null && row.mark_100 !== undefined ? String(row.mark_100) : '';
          }
        });
        setMockMarksRecords(map);
      } finally {
        if (!cancelled) setIsLoadingMockMarks(false);
      }
    };

    fetchMockMarks();
    return () => { cancelled = true; };
  }, [activeTab, selectedClassForAction, selectedSubjectForAction, selectedMockExamType, classStudents, teacherProfile?.school_id]);

  const handleMockMarkChange = (studentId, rawValue) => {
    if (rawValue === '') {
      setMockMarksRecords((prev) => ({ ...prev, [studentId]: '' }));
      return;
    }
    const num = parseFloat(rawValue);
    const clamped = isNaN(num) ? '' : Math.max(0, Math.min(100, num));
    setMockMarksRecords((prev) => ({ ...prev, [studentId]: clamped }));
  };

  const submitMockMarks = async () => {
    if (!isMarkEntryAuthorized) {
      toast.error('🔒 Marks entry is currently FROZEN by Admin.');
      return;
    }
    const activeSchoolId = localStorage.getItem('active_school_id') || teacherProfile?.school_id;
    const { data: authData } = await supabase.auth.getUser();
    const teacherUuid = authData?.user?.id || null;

    if (!activeSchoolId || !selectedClassForAction || !selectedSubjectForAction) {
      toast.error('Please select an examination class and subject first.');
      return;
    }

    const uniqueStudents = Array.from(
      new Map((visibleStudents || []).map((s) => [s.id, s])).values()
    );

    const entries = uniqueStudents
      .filter((s) => mockMarksRecords[s.id] !== '' && mockMarksRecords[s.id] !== undefined && !isNaN(parseFloat(mockMarksRecords[s.id])))
      .map((student) => {
        const score = parseFloat(mockMarksRecords[student.id]);
        return {
          school_id: activeSchoolId,
          academic_year: getCurrentAcademicYear(),
          exam_type: selectedMockExamType,
          section: student.section || resolveSectionForClass(selectedClassForAction),
          classLevel: (student.classLevel || resolveTargetClasses(selectedClassForAction)[0]).trim(),
          student_id: student.id,
          matricule: student.unique_code || student.matricule || '',
          subject_name: selectedSubjectForAction.trim(),
          trades_series: student.trades_series || student.trade_series || student.series || (selectedTrade !== 'ALL' ? selectedTrade : 'N/A'),
          mark_100: score,
          letter_grade: null,
          updated_by: teacherUuid,
          updated_at: new Date().toISOString(),
        };
      });

    if (entries.length === 0) {
      toast.error('Enter at least one mark (/100) before submitting.');
      return;
    }

    const { data: existingRows, error: fetchErr } = await supabase
      .from('mockmarks')
      .select('id, student_id')
      .eq('school_id', activeSchoolId)
      .eq('academic_year', getCurrentAcademicYear())
      .eq('exam_type', selectedMockExamType)
      .eq('subject_name', selectedSubjectForAction.trim())
      .in('student_id', entries.map((e) => e.student_id));

    if (fetchErr) {
      console.error('Mockmarks lookup error:', JSON.stringify(fetchErr));
      toast.error(`Lookup failed: ${fetchErr.message || fetchErr.details || 'Check RLS policies on mockmarks'}`);
      return;
    }

    const existingMap = new Map((existingRows || []).map((r) => [r.student_id, r.id]));
    const toInsert = [];

    for (const row of entries) {
      const existingId = existingMap.get(row.student_id);
      if (existingId) {
        const { error: updErr } = await supabase
          .from('mockmarks')
          .update({
            mark_100: row.mark_100,
            letter_grade: row.letter_grade,
            updated_by: row.updated_by,
            updated_at: row.updated_at,
          })
          .eq('id', existingId);
        if (updErr) {
          console.error('Mockmarks update error:', JSON.stringify(updErr));
          toast.error(`Update failed: ${updErr.message || updErr.details || 'Permission denied'}`);
          return;
        }
      } else {
        toInsert.push(row);
      }
    }

    if (toInsert.length > 0) {
      const { error: insErr } = await supabase.from('mockmarks').insert(toInsert);
      if (insErr) {
        console.error('Mockmarks insert error:', JSON.stringify(insErr));
        toast.error(`Save failed: ${insErr.message || insErr.details || 'Check RLS policies on mockmarks'}`);
        return;
      }
    }

    const msg = `${selectedMockExamType} marks (/100) saved for ${selectedClassForAction} — ${selectedSubjectForAction}. These scores are now live on the Admin Mock/Pre-Mock sheet.`;
    setMockSuccessBanner(msg);
    toast.success(`${selectedMockExamType} marks uploaded!`);
  };
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const saveCanvasDrawing = () => {
    if (!canvasRef.current) return;
    const canvas = canvasRef.current;
    const dataUrl = canvas.toDataURL('image/png');
    setDocContent((prev) => prev + `\n\n![Canvas Diagram](${dataUrl})\n\n`);
    alert("Drawing attached successfully to your document draft!");
  };

  const clearCanvas = () => {
    if (!canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const startDrawing = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
    setIsDrawing(true);
  };

  const draw = (e) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const quotesList = [
  { quote: "Education is the most powerful weapon which you can use to change the world.", author: "Nelson Mandela" },
  { quote: "The art of teaching is the art of assisting discovery.", author: "Mark Van Doren" },
  { quote: "Education is the master key that unlocks doors no force on earth can close.", author: "Norbert Che Nsuh" },
  { quote: "When you enlighten one mind in the classroom, you illuminate an entire generation.", author: "Norbert Che Nsuh" },
  { quote: "True prosperity begins when we share knowledge freely and lift every learner beside us.", author: "Norbert Che Nsuh" },
  { quote: "A great teacher does not merely deliver lessons; they awaken a lifelong hunger for discovery.", author: "Mark Van Doren" },
  { quote: "The highest art of teaching is sparking joy in both creative expression and deep understanding.", author: "Albert Einstein" },
  { quote: "Teaching students how to count is essential, but teaching them what truly counts shapes humanity.", author: "Bob Talbert" },
  { quote: "Every child deserves a champion who refuses to give up on them and insists they reach their peak.", author: "Rita Pierson" },
  { quote: "Knowledge is the only treasure that multiplies every time you give it away.", author: "African Proverb" },
  { quote: "We rise highest as a community when we measure our wealth by how many others we help succeed.", author: "Booker T. Washington" },
  { quote: "To teach is to touch a life forever and plant seeds of greatness you may never live to see bloom.", author: "Nelson Mandela" },
  { quote: "An investment in education always pays the richest dividends to both the individual and society.", author: "Benjamin Franklin" },
  { quote: "Leadership in the classroom means turning self-doubt into curiosity and potential into excellence.", author: "Marva Collins" },
  { quote: "When we educate a youth with purpose and character, we build a nation that cannot be shaken.", author: "Kofi Annan" },
  { quote: "No one becomes truly prosperous alone; every enduring triumph is built on shared wisdom and mutual support.", author: "Chinua Achebe" },
  { quote: "The mind is not a vessel to be filled, but a fire to be kindled with courage and discipline.", author: "Plutarch" },
  { quote: "Excellence is never an accident; it is the result of high intention, sincere effort, and wise guidance.", author: "Aristotle" },
  { quote: "A teacher affects eternity; you can never tell where their positive influence stops.", author: "Henry Adams" },
  { quote: "Give a learner the tools to think critically, and they will build prosperity wherever they stand.", author: "John Dewey" },
  { quote: "Helping another person prosper is the noblest architecture of a meaningful life.", author: "Maya Angelou" },
  { quote: "Education transforms mirrors into windows, allowing students to see possibilities beyond their horizon.", author: "Sydney J. Harris" },
  { quote: "Unity and shared knowledge turn ordinary classrooms into engines of community transformation.", author: "Julius Nyerere" },
  { quote: "Patience, passion, and clarity in teaching can turn the most reluctant learner into a future leader.", author: "Jaime Escalante" },
  { quote: "The future belongs to those who prepare for it today through relentless learning and generosity of spirit.", author: "Malcolm X" },
  { quote: "Wisdom grows in the soil of humility, hard work, and a willingness to uplift those coming behind us.", author: "Wangari Maathai" },
  { quote: "Great educators build bridges between where students are today and who the world needs them to be tomorrow.", author: "George Washington Carver" },
  { quote: "If we want a peaceful and thriving world, we must first cultivate excellence and empathy in our schools.", author: "Malala Yousafzai" },
  { quote: "It is the supreme art of the teacher to awaken joy in creative expression and knowledge.", author: "Albert Einstein" },
  { quote: "Teaching kids to count is fine, but teaching them what counts is best.", author: "Bob Talbert" }
  ];

  const insertSymbolIntoContent = (symbol) => {
    setDocContent((prev) => prev + ' ' + symbol);
  };

  const addShapeToCanvas = (type) => {
    const newShape = {
      id: Date.now(),
      type,
      x: 50,
      y: 50,
      width: 120,
      height: 80,
      label: type === 'rectangle' ? 'L = 10m' : 'Label',
      labelPosition: 'right',
    };
    setCanvasShapes((prev) => [...prev, newShape]);
  };

  const saveDraftLocally = () => {
    setIsSavingLocal(true);
    const draftData = {
      docTitle,
      docContent,
      selectedDocType,
      canvasShapes,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem('nsuhrecords_lesson_draft', JSON.stringify(draftData));
    setLastSavedTime(new Date().toLocaleTimeString());
    setTimeout(() => setIsSavingLocal(false), 400);
  };

  const syncDraftToSupabase = async () => {
    if (!docTitle.trim() || !docContent.trim()) {
      alert("Please enter a title and document content before syncing.");
      return;
    }

    setIsSyncingToSupabase(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("User not authenticated");

      const documentPayload = {
        school_id: teacherProfile?.school_id || 'DEFAULT_SCHOOL',
        teacher_id: user.id,
        academic_year: currentAcademicYear,
        title: docTitle,
        doc_type: selectedDocType,
        subject: selectedSubjectForAction,
        classLevel: selectedClassForAction,
        section: selectedSection,
        content: docContent,
        drawing_data: canvasRef.current ? canvasRef.current.toDataURL() : null,
        updated_at: new Date().toISOString()
      };

      const { error } = await supabase
        .from('teacher_documents')
        .upsert([documentPayload]);

      if (error) throw error;

      setLastSavedTime(`Synced: ${new Date().toLocaleTimeString()}`);
      alert(`Document successfully synced for Academic Year ${currentAcademicYear}!`);
    } catch (err) {
      console.error("Cloud Sync Error:", err);
      alert(`Sync failed: ${err.message}`);
    } finally {
      setIsSyncingToSupabase(false);
    }
  };

  const getSubjectToolConfig = (subjectName) => {
    const sub = (subjectName || '').toLowerCase();
    if (sub.includes('math')) return { category: 'math', showCanvas: true, showAccents: false };
    if (sub.includes('phys') || sub.includes('elect')) return { category: 'physics', showCanvas: true, showAccents: false };
    if (sub.includes('chem')) return { category: 'chemistry', showCanvas: true, showAccents: false };
    if (sub.includes('mech') || sub.includes('build') || sub.includes('draw')) return { category: 'mechanical', showCanvas: true, showAccents: false };
    if (sub.includes('french') || sub.includes('français')) return { category: 'none', showCanvas: false, showAccents: true };
    return { category: 'math', showCanvas: true, showAccents: true };
  };

  const saveDocumentToDevice = () => {
    if (!docTitle.trim()) {
      alert('Please enter a document title before saving.');
      return;
    }
    const newDoc = {
      id: 'doc_' + Date.now(),
      title: docTitle,
      content: docContent,
      type: selectedDocType,
      shapes: canvasShapes,
      savedAt: new Date().toLocaleDateString() + ' ' + new Date().toLocaleTimeString(),
    };

    const existingDocs = JSON.parse(localStorage.getItem('nsuhrecords_saved_docs') || '[]');
    const updatedDocs = [newDoc, ...existingDocs.filter(d => d.id !== newDoc.id)];
    
    localStorage.setItem('nsuhrecords_saved_docs', JSON.stringify(updatedDocs));
    setNotesAndTests(updatedDocs);
    setLastSavedTime('Saved to phone at ' + new Date().toLocaleTimeString());
  };

  const openLocalDocument = (doc) => {
    setDocTitle(doc.title || '');
    setDocContent(doc.content || '');
    setSelectedDocType(doc.type || 'note');
    setCanvasShapes(doc.shapes || []);
  };

  const exportToWord = () => {
    if (!docTitle.trim() && !docContent.trim()) {
      alert('Document is empty. Please add a title or content before exporting.');
      return;
    }

    const fileName = (docTitle || 'Lesson_Note').replace(/[^a-z0-9]/gi, '_').toLowerCase() + '.doc';
    
    const htmlContent = `
      <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
      <head>
        <meta charset='utf-8'>
        <title>${docTitle || 'Lesson Note'}</title>
        <style>
          body { font-family: 'Calibri', 'Segoe UI', sans-serif; margin: 1in; font-size: 12pt; line-height: 1.5; color: #1a1a1a; }
          h1 { color: #1b4332; border-bottom: 2px solid #1b4332; padding-bottom: 5px; font-size: 18pt; }
          .meta-info { font-style: italic; color: #555; margin-bottom: 20px; }
          .shape-box { border: 1px dashed #666; padding: 10px; margin: 15px 0; background-color: #f9f9f9; }
        </style>
      </head>
      <body>
        <h1>${docTitle || 'Untitled Document'}</h1>
        <div class="meta-info">
          <p><strong>Type:</strong> ${selectedDocType === 'note' ? 'Lesson Note' : 'Test Paper / Exam'}</p>
          <p><strong>Subject:</strong> ${selectedSubjectForAction || 'General'} | <strong>Class:</strong> ${selectedClassForAction || 'N/A'}</p>
          <p><strong>Generated:</strong> ${new Date().toLocaleDateString()}</p>
        </div>
        <hr/>
        <div class="content">
          ${docContent.replace(/\n/g, '<br/>')}
        </div>
        ${canvasShapes.length > 0 ? `
          <div class="shape-box">
            <h3>Diagrams & Shape Labels Included (${canvasShapes.length})</h3>
            <ul>
              ${canvasShapes.map(s => `<li><strong>${s.type.toUpperCase()}:</strong> ${s.label || 'No label'} (Position: X:${s.x}, Y:${s.y})</li>`).join('')}
            </ul>
          </div>
        ` : ''}
      </body>
      </html>
    `;

    const blob = new Blob(['\ufeff' + htmlContent], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportToText = () => {
    const fileName = (docTitle || 'Document').replace(/[^a-z0-9]/gi, '_').toLowerCase() + '.txt';
    const textContent = `TITLE: ${docTitle}\nTYPE: ${selectedDocType}\nSUBJECT: ${selectedSubjectForAction}\nDATE: ${new Date().toLocaleDateString()}\n\n${docContent}`;
    
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const triggerPrintPDF = () => {
    window.print();
  };

 useEffect(() => {
    if (!teacherProfile?.schedules || Object.keys(teacherProfile.schedules).length === 0) return;

    const availableSubjects = teacherProfile.subjects || Object.keys(teacherProfile.schedules);
    
    // Auto-select initial subject if empty
    let activeSub = selectedSubjectForAction;
    if (!activeSub && availableSubjects.length > 0) {
      activeSub = availableSubjects[0];
      setSelectedSubjectForAction(activeSub);
    }

    if (activeSub && teacherProfile.schedules[activeSub]) {
      const slots = teacherProfile.schedules[activeSub] || [];
      const uniqueClasses = [...new Set(slots.map((s) => s.className).filter(Boolean))];
      if (uniqueClasses.length > 0 && (!selectedClassForAction || !uniqueClasses.includes(selectedClassForAction))) {
        setSelectedClassForAction(uniqueClasses[0]);
      }
    }
  }, [teacherProfile?.schedules, teacherProfile?.subjects, selectedSubjectForAction]);
useEffect(() => {
    if (!teacherProfile?.schedules || !selectedSubjectForAction || !selectedClassForAction) {
      setSelectedTrade('ALL');
      return;
    }

    const slots = teacherProfile.schedules[selectedSubjectForAction] || [];
    const matchedSlot = slots.find(
      (s) => (s.className || s.classLevel)?.trim() === selectedClassForAction.trim()
    );

    setSelectedTrade(matchedSlot?.tradeSeries || 'ALL');
  }, [teacherProfile?.schedules, selectedSubjectForAction, selectedClassForAction]);

  const fetchClassLogs = async () => {
    if (!selectedClassLog) return;
    const activeSchoolId = localStorage.getItem('active_school_id') || teacherProfile?.school_id;

    setIsLoadingLogs(true);

    try {
      if (typeof db !== 'undefined' && db?.lesson_logs) {
        const localLogs = await db.lesson_logs
          .where({
            classLevel: selectedClassLog.className,
            subject: selectedClassLog.subject
          })
          .reverse()
          .sortBy('logged_at');

        if (localLogs && localLogs.length > 0) {
          setLogsList(localLogs);
        }
      }

      if (navigator.onLine && activeSchoolId) {
        const { data, error } = await supabase
          .from('lesson_logs')
          .select('*')
          .eq('school_id', activeSchoolId)
          .eq('classLevel', selectedClassLog.className)
          .eq('subject', selectedClassLog.subject)
          .order('logged_at', { ascending: false });

        if (error) {
          console.error("❌ [ClassLogs Fetch Error]:", error.message || error.details || JSON.stringify(error));
        } else if (data) {
          setLogsList(data);
          if (typeof db !== 'undefined' && db?.lesson_logs) {
            await db.lesson_logs.bulkPut(data);
          }
        }
      }
    } catch (err) {
      console.error("💥 [ClassLogs Fetch Exception]:", err.message || err);
    } finally {
      setIsLoadingLogs(false);
    }
  };
  
  useEffect(() => {
    fetchClassLogs();
  }, [selectedClassLog, teacherProfile?.school_id]);

  const handleSaveLessonLog = async () => {
    if (!lessonText.trim() && !lessonTitle.trim()) {
      alert("Please enter at least a lesson title or lesson content.");
      return;
    }

    const activeSchoolId = localStorage.getItem('active_school_id') || teacherProfile?.school_id;
    const teacherId = teacherProfile?.teacher_id || teacherProfile?.id || localStorage.getItem('teacher_id');

    if (!activeSchoolId) {
      alert("⚠️ Save Error: active_school_id is missing.");
      return;
    }

    setIsSavingLog(true);

    const logPayload = {
      school_id: activeSchoolId,
      teacher_id: String(teacherId || 'TEACHER'),
      teacher_name: teacherProfile?.fullName || teacherProfile?.full_name || teacherProfile?.name || 'Teacher',
      subject: selectedClassLog?.subject || '',
      classLevel: selectedClassLog?.className || '',
      lesson_title: lessonTitle.trim() || 'Untitled Lesson',
      learning_outcome: learningOutcome.trim() || 'N/A',
      lesson_content: lessonText.trim(),
      homework_project: homeworkProject.trim() || 'None assigned',
      status: 'SUBMITTED',
      logged_at: new Date().toISOString(),
      academic_year: typeof getCurrentAcademicYear === 'function' ? getCurrentAcademicYear() : '2026/2027',
      trades_series: selectedClassLog?.trades_series || selectedClassLog?.tradeSeries || null
    };

    try {
      if (navigator.onLine) {
        let response;
        if (editingLogId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(editingLogId)) {
          response = await supabase
            .from('lesson_logs')
            .update({
              lesson_title: logPayload.lesson_title,
              learning_outcome: logPayload.learning_outcome,
              lesson_content: logPayload.lesson_content,
              homework_project: logPayload.homework_project
            })
            .eq('id', editingLogId)
            .select();
        } else {
          response = await supabase
            .from('lesson_logs')
            .insert([logPayload])
            .select();
        }

        if (response.error) {
          console.error("❌ [ClassLogs Supabase Save Error]:", response.error);
          alert(`Supabase Error (${response.error.code}): ${response.error.message}`);
        } else {
          console.log("✅ [ClassLogs Supabase Save Success]:", response.data);
          if (typeof toast !== 'undefined' && toast.success) {
            toast.success("Lesson log saved to Supabase successfully!");
          }
        }
      }

      if (typeof db !== 'undefined' && db?.lesson_logs) {
        const dexieId = editingLogId || (crypto.randomUUID ? crypto.randomUUID() : `LOG_${Date.now()}`);
        await db.lesson_logs.put({ ...logPayload, id: dexieId });
      }

      setLessonTitle('');
      setLearningOutcome('');
      setLessonText('');
      setHomeworkProject('');
      setEditingLogId(null);

      if (typeof fetchClassLogs === 'function') await fetchClassLogs();
    } catch (err) {
      console.error("💥 [ClassLogs Save Exception]:", err);
      alert(`Save failed: ${err.message}`);
    } finally {
      setIsSavingLog(false);
    }
  };

// Real-time listener for Mark Lock / Freeze status toggled by Admin
  useEffect(() => {
    const activeSchoolId = typeof window !== 'undefined' ? localStorage.getItem('active_school_id') : null;
    const teacherId = typeof window !== 'undefined' ? (localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id')) : null;

    if (!activeSchoolId || !teacherId) return;

    const channel = supabase
      .channel(`realtime_teacher_lock_${teacherId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'teachers',
          filter: `teacher_id=eq.${teacherId}`
        },
        (payload) => {
          if (payload.new && typeof payload.new.is_marks_locked !== 'undefined') {
            const isLocked = payload.new.is_marks_locked;
            setIsMarkEntryAuthorized(!isLocked);

            if (isLocked) {
              if (typeof toast !== 'undefined' && toast.error) {
                toast.error('🔒 Notice: Mark entry has been FROZEN by Administrator.');
              }
            } else {
              if (typeof toast !== 'undefined' && toast.success) {
                toast.success('🔓 Notice: Mark entry has been RELEASED by Administrator.');
              }
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);
// Recurring phone/device pop-up reminder: no marks submitted yet OR some students still have missing marks
  useEffect(() => {
    const reminderInterval = setInterval(async () => {
      const activeSchoolId = typeof window !== 'undefined' ? localStorage.getItem('active_school_id') : null;
      const teacherId =
        typeof window !== 'undefined'
          ? localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id')
          : null;
      if (!activeSchoolId || !teacherId) return;

      try {
        const [{ data: students }, { data: marks }] = await Promise.all([
          supabase.from('students').select('id, student_id, full_name, name').eq('school_id', activeSchoolId),
          supabase.from('marks').select('*').eq('school_id', activeSchoolId).eq('teacher_id', teacherId),
        ]);

        if (!Array.isArray(students) || students.length === 0) return;

        const validMarks = Array.isArray(marks)
          ? marks.filter((m) => m.score !== null && m.score !== undefined && String(m.score).trim() !== '')
          : [];

        let body = '';
        if (validMarks.length === 0) {
          body = `No marks submitted yet (${students.length} student(s) in school). Please submit marks.`;
        } else {
          const submittedIds = new Set(
            validMarks.map((m) => String(m.student_id ?? m.student_uuid ?? ''))
          );
          const missingStudents = students.filter((s) => {
            const sid = String(s.student_id ?? s.id ?? '');
            return sid && !submittedIds.has(sid);
          });

          if (missingStudents.length > 0) {
            const sampleNames = missingStudents
              .slice(0, 3)
              .map((s) => s.full_name || s.name || 'Student')
              .join(', ');
            body = `${missingStudents.length} student(s) still have no marks (${sampleNames}). Please complete them.`;
          }
        }

        if (body) {
          try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(740, ctx.currentTime);
            osc.frequency.setValueAtTime(554, ctx.currentTime + 0.14);
            gain.gain.setValueAtTime(0.16, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.34);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.35);
          } catch (_) {}

          if (typeof window !== 'undefined' && 'Notification' in window) {
            if (Notification.permission === 'default') {
              await Notification.requestPermission();
            }
            if (Notification.permission === 'granted') {
              new Notification('ClassLogs • Marks Reminder', {
                body,
                icon: '/cls-logo.png',
                tag: `marks-reminder-${activeSchoolId}-${teacherId}`,
              });
            }
          }
        }
      } catch (_) {}
    }, 60000);

    return () => clearInterval(reminderInterval);
  }, []);
  
 useEffect(() => {
    const fetchTeacherAndSchool = async () => {
      const activeSchoolId = typeof window !== 'undefined' ? localStorage.getItem('active_school_id') : null;
      const teacherId = typeof window !== 'undefined' ? (localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id')) : null;

      if (!activeSchoolId || !teacherId) return;
   try {
        const cached = localStorage.getItem(`teacher_profile_cache_${activeSchoolId}_${teacherId}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          setTeacherProfile(parsed);
          setIsMarkEntryAuthorized(!parsed.is_marks_locked);
        }
      } catch (_) {}
      // 1. Fetch teacher record STRICTLY locked to the active school
      const { data: teacherData, error: teacherErr } = await supabase
        .from('teachers')
        .select('*')
        .eq('teacher_id', teacherId)
        .eq('school_id', activeSchoolId)
        .maybeSingle();

      if (teacherData && !teacherErr) {
        setTeacherProfile(teacherData);
        setIsMarkEntryAuthorized(!teacherData.is_marks_locked);
      }

     // 2. Fetch school details strictly matching activeSchoolId
      const { data: schoolData, error: schoolErr } = await supabase
        .from('school_details')
        .select('*')
        .eq('school_id', activeSchoolId)
        .maybeSingle();

      if (schoolData && !schoolErr) {
        setSchoolDetails(schoolData);
        const resolvedName = schoolData.name || schoolData.school_name || 'Assigned School';
        setSchoolName(resolvedName);
        if (typeof window !== 'undefined' && activeSchoolId) {
          localStorage.setItem(`active_school_name_${activeSchoolId}`, resolvedName);
        }
      }

      // 3. Trigger offline sync restricted to active school
      downloadFullSchoolData(activeSchoolId);
      syncOfflineQueueToSupabase();
    };

    fetchTeacherAndSchool();
  }, []);

  // 2-Second Live Data Sync (refreshes teacher profile/schedule/lock status without wiping typed inputs)
  useEffect(() => {
    const syncInterval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const activeSchoolId = typeof window !== 'undefined' ? localStorage.getItem('active_school_id') : null;
      const teacherId =
        typeof window !== 'undefined'
          ? localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id')
          : null;
      if (!activeSchoolId || !teacherId) return;

      try {
        const { data: freshTeacher, error } = await supabase
          .from('teachers')
          .select('*')
          .eq('teacher_id', teacherId)
          .eq('school_id', activeSchoolId)
          .maybeSingle();

        if (!error && freshTeacher) {
          setTeacherProfile((prev) => {
            const prevStr = JSON.stringify(prev || {});
            const nextStr = JSON.stringify(freshTeacher);
            return prevStr === nextStr ? prev : freshTeacher;
          });
          setIsMarkEntryAuthorized(!freshTeacher.is_marks_locked);
        }
      } catch (_) {}
    }, 2000);

    return () => clearInterval(syncInterval);
  }, []);

useEffect(() => {
    if (teacherProfile?.schedules) {
      latestSchedulesRef.current = teacherProfile.schedules;
    }
  }, [teacherProfile?.schedules]);

  useEffect(() => {
    const activeSchoolId = typeof window !== 'undefined' ? localStorage.getItem('active_school_id') : null;
    const teacherId = typeof window !== 'undefined' ? (localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id')) : null;

    if (!activeSchoolId || !teacherId) return;

    const channel = supabase
      .channel(`realtime_teacher_schedule_${teacherId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'teachers',
          filter: `teacher_id=eq.${teacherId}`
        },
        (payload) => {
          const updated = payload.new;
          if (!updated) return;

          const oldSchedStr = JSON.stringify(latestSchedulesRef.current || {});
          const newSchedStr = JSON.stringify(updated.schedules || {});

          if (oldSchedStr !== newSchedStr) {
            const changeMsg = buildScheduleChangeMessage(
              latestSchedulesRef.current,
              updated.schedules || {}
            );

            latestSchedulesRef.current = updated.schedules || {};
            setTeacherProfile((prev) => ({
              ...prev,
              ...updated,
              subjects: updated.subjects || Object.keys(updated.schedules || {}),
              schedules: updated.schedules || {}
            }));

            setLiveScheduleAlert({
              message: changeMsg,
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            });

            playTimetableUpdateSound();
showSystemAlertNotification('ClassLogs (CLs) Update', changeMsg, '/icon-192x192.png');
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);
  const getActiveSeqKeys = (term) => {
    if (term === 'Term 2') return { key1: 'seq3_mark', key2: 'seq4_mark', label1: 'SEQ 3', label2: 'SEQ 4' };
    if (term === 'Term 3') return { key1: 'seq5_mark', key2: 'seq6_mark', label1: 'SEQ 5', label2: 'SEQ 6' };
    return { key1: 'seq1_mark', key2: 'seq2_mark', label1: 'SEQ 1', label2: 'SEQ 2' };
  };

  useEffect(() => {
    setCurrentTime(new Date());
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);

    fetch('https://api.quotable.io/random?tags=education|wisdom|success|learning')
      .then(res => res.json())
      .then(data => {
        if (data?.content) {
          setCurrentQuote({ quote: data.content, author: data.author || 'Unknown' });
        }
      })
      .catch(() => {
        const randomFallback = quotesList[Math.floor(Math.random() * quotesList.length)];
        setCurrentQuote(randomFallback);
      });

    return () => clearInterval(timer);
  }, []);

  const changeTab = (tabId) => {
    if (tabId !== activeTab) {
      setActiveTab(tabId);
      setNavigationHistory(prev => [...prev, tabId]);
    }
  };

  const handleGoBack = () => {
    if (navigationHistory.length > 1) {
      const newHistory = [...navigationHistory];
      newHistory.pop();
      const previousTab = newHistory[newHistory.length - 1];
      setNavigationHistory(newHistory);
      setActiveTab(previousTab);
    }
  };

  const handleAttendanceChange = (studentId, status) => {
    setAttendanceRecords(prev => ({
      ...prev,
      [studentId]: status
    }));
  };

  const handleMarkChange = (studentId, field, rawValue) => {
    const numValue = parseFloat(rawValue);
    const clampedValue = isNaN(numValue) ? '' : Math.max(0, Math.min(20, numValue));

    setMarksRecords(prev => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {}),
        [field]: clampedValue
      }
    }));
  };
  useEffect(() => {
    let isCancelled = false;

    const fetchDashboardData = async () => {1
      const activeSchoolId = localStorage.getItem('active_school_id') || teacherProfile?.school_id;

      if (!activeSchoolId || !selectedClassForAction || !selectedSubjectForAction || !selectedTerm) {
        setClassStudents([]);
        setMarksRecords({});
        return;
      }

      setIsLoadingStudents(true);

      try {
        const cleanClass = selectedClassForAction.trim();
        const lowerClass = cleanClass.toLowerCase();
        const isSixthFormOrTech = lowerClass.includes('sixth') || lowerClass.includes('l6') || lowerClass.includes('u6') || lowerClass.includes('tech') || lowerClass.includes('form 6');

        let fetchedStudents = [];
        if (navigator.onLine) {
          let studentQuery = supabase
            .from('students')
            .select('*')
            .eq('school_id', activeSchoolId)
            .in('classLevel', resolveTargetClasses(cleanClass));

          if (isSixthFormOrTech && selectedTrade && selectedTrade !== 'ALL' && selectedTrade !== 'N/A') {
            studentQuery = studentQuery.eq('trades_series', selectedTrade);
          }

          const { data: students, error: studErr } = await studentQuery.order('fullName', { ascending: true });
          if (studErr) throw studErr;
          fetchedStudents = students || [];
        } else {
          try {
            if (db?.students) {
              fetchedStudents = await db.students
                .where({ school_id: activeSchoolId, classLevel: { $in: resolveTargetClasses(cleanClass) } })
                .toArray();
            }
          } catch (dexieErr) {
            console.warn('Dexie offline student read warning:', dexieErr);
          }
        }

        if (isCancelled) return;
        setClassStudents(fetchedStudents);

        const studentIds = fetchedStudents.map((s) => s.id);
        if (studentIds.length === 0) {
          setMarksRecords({});
          return;
        }

        const normalizedTerm = selectedTerm.split(' ')[0] + ' ' + selectedTerm.split(' ')[1];
        let marks = [];

        if (navigator.onLine) {
          const { data, error: markErr } = await supabase
            .from('marks')
            .select('*')
            .eq('school_id', activeSchoolId)
            .eq('academic_year', getCurrentAcademicYear())
            .ilike('term', `${normalizedTerm.trim()}%`)
            .in('student_id', studentIds);

          if (markErr) console.warn('Notice loading marks:', markErr.message);
          marks = data || [];
        }

        const loadedMarks = {};
        (marks || []).forEach(item => {
          if (!selectedSubjectForAction || item.subject_name?.trim().toLowerCase() === selectedSubjectForAction.trim().toLowerCase()) {
            loadedMarks[item.student_id] = {
              seq1_mark: item.seq1_mark ?? '',
              seq2_mark: item.seq2_mark ?? '',
              seq3_mark: item.seq3_mark ?? '',
              seq4_mark: item.seq4_mark ?? '',
              seq5_mark: item.seq5_mark ?? '',
              seq6_mark: item.seq6_mark ?? ''
            };
          }
        });

        setMarksRecords(loadedMarks);

      } catch (err) {
        console.error('Error fetching dashboard data:', err);
      } finally {
        if (!isCancelled) setIsLoadingStudents(false);
      }
    };

    fetchDashboardData();

    return () => {
      isCancelled = true;
    };

  }, [selectedClassForAction, selectedSubjectForAction, selectedTerm, selectedTrade, teacherProfile]);
const visibleStudents = useMemo(() => {
    if (!selectedTrade || selectedTrade === 'ALL' || selectedTrade === 'N/A') {
      return classStudents;
    }
    const target = selectedTrade.trim().toLowerCase();
    return (classStudents || []).filter((s) => {
      const val = (s.trades_series || s.trade_series || s.series || s.trade || '').trim().toLowerCase();
      return val === target || val.startsWith(`${target} -`) || val.startsWith(`${target}-`);
    });
  }, [classStudents, selectedTrade]);

  if (!isMounted) {
    return null;
  }

  const submitAttendance = async () => {
    const activeSchoolId = localStorage.getItem('active_school_id') || teacherProfile?.school_id;
    const teacherId = localStorage.getItem('teacher_id') || teacherProfile?.id;

    if (!activeSchoolId || !selectedClassForAction) {
      alert('Missing school or class context');
      return;
    }
    if (!classStudents || classStudents.length === 0) {
      alert('No students found for this class');
      return;
    }

    const today = new Date();
    const currentDateStr = today.toISOString().split('T')[0];
    const currentDayStr = today.toLocaleDateString('en-US', { weekday: 'long' });
    const currentTimeStr = today.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const recordsToInsert = visibleStudents.map((student) => ({
      id: crypto.randomUUID ? crypto.randomUUID() : `ATT_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
      school_id: activeSchoolId,
      teacher_id: teacherId,
      student_id: student.id,
      unique_code: student.unique_code || student.matricule || null,
      classLevel: selectedClassForAction,
      subject_name: selectedSubjectForAction,
      status: attendanceRecords[student.id] || 'Present',
      attendance_date: currentDateStr,
      academic_year: typeof getCurrentAcademicYear === 'function' ? getCurrentAcademicYear() : '2026/2027',
      day_of_week: currentDayStr,
      time_recorded: currentTimeStr
    }));

    try {
      if (db?.attendance) {
        await db.attendance.bulkPut(recordsToInsert);
      }
      if (db?.pendingSyncQueue) {
        await db.pendingSyncQueue.add({
          action_type: 'UPSERT',
          table_name: 'attendance',
          payload: recordsToInsert,
          timestamp: Date.now()
        });
      }
    } catch (localErr) {
      console.warn('Local save warning:', localErr);
    }

    if (navigator.onLine) {
      const { error } = await supabase
        .from('attendance')
        .upsert(recordsToInsert, { onConflict: 'school_id,student_id,attendance_date,subject_name' });

      if (error) {
        console.error('Supabase sync notice:', error.message || error);
        alert('Failed to sync with online database: ' + (error.message || 'Error'));
        return;
      }

      if (db?.pendingSyncQueue) {
        await db.pendingSyncQueue.where('table_name').equals('attendance').delete();
      }
    }

    alert(`✅ Success! Attendance submitted for ${currentDayStr}, ${currentDateStr}`);
    
    if (typeof toast !== 'undefined' && toast.success) {
      toast.success(`Attendance submitted for ${currentDayStr}, ${currentDateStr}!`);
    }

    setSubmissionStatus((prev) => ({
      ...prev,
      attendanceSubmitted: true,
      lastUpdated: `${currentDayStr} at ${currentTimeStr}`
    }));
  };

  const submitMarks = async () => {
    const activeSchoolId = localStorage.getItem('active_school_id') || teacherProfile?.school_id;
    const teacherId = localStorage.getItem('teacher_id') || teacherProfile?.id;

    if (!activeSchoolId) {
      toast.error('Active school ID is missing');
      return;
    }

    if (!selectedClassForAction || !selectedSubjectForAction) {
      toast.error('Please select a class and subject first');
      return;
    }

    const now = new Date();
    const currentDayStr = now.toLocaleDateString('en-US', { weekday: 'long' });
    const currentTimestr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const resolvedSubjectName = selectedSubjectForAction;

    const uniqueStudents = Array.from(
      new Map((visibleStudents || []).map((s) => [s.id, s])).values()
    );

  const parseMarkInput = (val) => {
      if (val === '' || val === null || val === undefined || String(val).trim() === '-') {
        return null;
      }
      const parsed = parseFloat(val);
      return isNaN(parsed) ? null : parsed;
    };

    const recordsToInsert = uniqueStudents
      .map((student) => {
        const studentEntry = marksRecords[student.id] || {};

        const s1 = parseMarkInput(studentEntry.seq1_mark);
        const s2 = parseMarkInput(studentEntry.seq2_mark);
        const s3 = parseMarkInput(studentEntry.seq3_mark);
        const s4 = parseMarkInput(studentEntry.seq4_mark);
        const s5 = parseMarkInput(studentEntry.seq5_mark);
        const s6 = parseMarkInput(studentEntry.seq6_mark);

        return {
          school_id: activeSchoolId,
          teacher_id: teacherId,
          student_id: student.id,
          unique_code: student.unique_code || student.matricule || null,
          classLevel: selectedClassForAction,
          section: student.section || null,
          subject_name: resolvedSubjectName,
          term: selectedTerm,
          academic_year: getCurrentAcademicYear(),
          seq1_mark: s1,
          seq2_mark: s2,
          seq3_mark: s3,
          seq4_mark: s4,
          seq5_mark: s5,
          seq6_mark: s6,
        };
      })
      .filter((rec) =>
        [rec.seq1_mark, rec.seq2_mark, rec.seq3_mark, rec.seq4_mark, rec.seq5_mark, rec.seq6_mark]
          .some((mark) => mark !== null)
      );

    if (recordsToInsert.length === 0) {
      toast.error('Please enter at least one mark before submitting.');
      return;
    }

    const response = await supabase
      .from('marks')
      .upsert(recordsToInsert, { onConflict: 'school_id,student_id,subject_name,term,academic_year' });

    const { error } = response;

    if (!error) {
      const successMsg = `Marks successfully submitted for ${selectedClassForAction} - ${selectedSubjectForAction} (${selectedTerm}). Report cards will reflect these values. Please check the marks carefully for any mistakes.`;
      
      setSuccessBanner(successMsg);
      toast.success('Marks saved successfully!');
      setSubmissionStatus((prev) => ({
        ...prev,
        marksSubmitted: true,
        lastUpdated: `${currentDayStr} at ${currentTimestr}`
      }));
    }
  };

  const downloadTimetable = () => {
    toast.success('Timetable downloaded successfully!');
  };

  return (
    <div className="min-h-screen w-full max-w-[100vw] overflow-x-hidden touch-pan-y bg-slate-100 text-slate-900 font-sans">
      <header className="bg-white border-b-2 border-slate-200 px-4 sm:px-8 py-4 shadow-md relative z-30">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
        
        {/* Top / Left Row: Navigation & Institutional Branding */}
        <div className="flex items-center justify-between w-full md:w-auto gap-4">
          <div className="flex items-center gap-3">


            <div className="w-11 h-11 bg-slate-900 rounded-xl border-2 border-slate-700 flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
              {schoolDetails?.logo_url ? (
                <img src={schoolDetails.logo_url} alt="School Logo" className="w-full h-full object-cover" />
              ) : (
                <span className="text-xs font-black text-emerald-400 tracking-wider">LOGO</span>
              )}
            </div>

            <div className="text-left border-l-2 border-slate-200 pl-3">
              <p className="text-xs text-slate-500 font-medium">
                Welcome, <strong className="text-slate-900 font-bold text-sm">{teacherProfile?.name || teacherProfile?.full_name || 'Teacher'}</strong>
              </p>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[10px] bg-slate-100 text-slate-700 font-mono font-bold px-2 py-0.5 rounded border border-slate-300">
                  {currentAcademicYear ? `AY: ${currentAcademicYear}` : 'Active Portal'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Center Section: Full School Title Display */}
        <div className="text-center w-full md:w-auto px-2">

        <h1 className="text-lg sm:text-xl md:text-2xl font-black text-slate-900 tracking-tight leading-snug uppercase">
  {schoolDetails?.name || schoolName || (typeof window !== 'undefined' ? localStorage.getItem(`active_school_name_${localStorage.getItem('active_school_id')}`) : '') || 'Assigned School'}
</h1>
        </div>

        {/* Right Section: Status Badges */}
        <div className="flex items-center justify-center md:justify-end gap-2.5 w-full md:w-auto shrink-0">
          <span className={`text-xs px-3 py-1 rounded-full font-bold border shadow-2xs flex items-center gap-1.5 ${
            teacherProfile?.isAuthorized !== false
              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
              : 'bg-rose-50 text-rose-800 border-rose-300'
          }`}>
            <span className={`w-2 h-2 rounded-full ${teacherProfile?.isAuthorized !== false ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`}></span>
            {teacherProfile?.isAuthorized !== false ? 'Active Session' : 'Restricted'}
          </span>
          
          <span className="text-xs font-semibold text-slate-600 bg-slate-100 border border-slate-300 px-3 py-1 rounded-full shadow-2xs">
            {submissionStatus?.marksSubmitted ? 'Uploaded' : 'Pending Entry'}
          </span>
        </div>
         
      </div>
    </header>

      {/* Daily Inspiration Quote Banner */}
      <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-8 py-2.5 flex flex-col sm:flex-row justify-between items-center gap-1.5 text-xs">
        <p className="italic text-slate-600 font-medium text-center sm:text-left">
          &ldquo;{currentQuote.quote}&rdquo; — <span className="font-bold text-slate-900">{currentQuote.author}</span>
        </p>
        <span className="text-[10px] font-mono font-semibold text-slate-400 tracking-wider uppercase shrink-0">
          ClassLogs Daily Inspiration
        </span>
     </div>

      {/* Navigation Tab Bar */}
      <nav className="bg-white border-b border-slate-200 px-4 sm:px-8 flex space-x-2 sm:space-x-6 overflow-x-auto shadow-2xs">
        {[
          { id: 'overview', label: 'My Overview & Timetable' },
          { id: 'attendance', label: 'Mark Attendance' },
          { id: 'grades', label: 'Fill Student Marks' },
          ...(assignedExamClasses.length > 0
            ? [{ id: 'mock_grades', label: 'Fill Pre-Mock / Mock Marks' }]
            : []),
          { id: 'progression', label: 'Lesson Logs & Progression' },
          { id: 'notes_tests', label: 'Lesson Notes & Test Bank' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => changeTab(tab.id)}
            className={`py-3.5 px-3 text-xs sm:text-sm font-semibold border-b-2 transition-all whitespace-nowrap active:scale-95 ${
              activeTab === tab.id
                ? 'border-emerald-600 text-emerald-700 font-bold bg-emerald-50/40 rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50 rounded-t-lg'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main className="w-full px-3 sm:px-8 py-6 space-y-6">
        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="bg-slate-800 border border-slate-700 rounded-xl p-5 shadow-md flex flex-col md:flex-row items-center justify-between gap-6">
  <div className="flex items-center gap-4 w-full md:w-auto">
    <div className="w-16 h-16 rounded-full bg-slate-900 border border-slate-600 overflow-hidden flex items-center justify-center flex-shrink-0">
      {teacherProfile?.photo ? (
        <img src={teacherProfile.photo} alt="Teacher Profile" className="w-full h-full object-cover" />
      ) : (
        <span className="text-xl font-bold text-emerald-400">
          {teacherProfile?.full_name?.charAt(0) || 'T'}
        </span>
      )}
    </div>
    <div>
      <h2 className="text-lg font-bold text-white">{teacherProfile?.name || 'Teacher Profile'}</h2>
      <p className="text-xs text-slate-400">{teacherProfile?.email || 'No email provided'}</p>
      <p className="text-xs text-slate-400">{teacherProfile?.contact || 'No phone provided'}</p>
    </div>
  </div>

  <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-slate-900 px-4 py-3 rounded-xl border border-slate-700 w-full md:w-auto">
    <div className="flex items-center justify-between sm:block border-b sm:border-b-0 border-slate-800 pb-2 sm:pb-0">
      <span className="block text-[10px] text-slate-400 uppercase font-semibold tracking-wider">Teacher ID</span>
      <span className="text-xs font-mono font-bold text-emerald-400">{teacherProfile?.teacher_id || 'ID Pending'}</span>
    </div>

    <div className="grid grid-cols-2 sm:flex sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(teacherProfile?.teacher_id || '')}
        className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs px-3 py-2 rounded-lg whitespace-nowrap text-center"
      >
        Copy ID
      </button>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-600 font-semibold text-xs px-3 py-2 rounded-lg whitespace-nowrap text-center"
      >
        Refresh
      </button>
      <button
        type="button"
        onClick={requestAlertPermission}
        className="bg-blue-950/90 hover:bg-blue-900 text-blue-300 border border-blue-700/60 font-semibold text-xs px-3 py-2 rounded-lg whitespace-nowrap text-center"
      >
        Enable Alerts
      </button>
      <button
        type="button"
        onClick={() => {
          const sid = localStorage.getItem('active_school_id');
          const tid = localStorage.getItem('active_teacher_id') || localStorage.getItem('teacher_id');
          if (sid && tid) localStorage.removeItem(`teacher_profile_cache_${sid}_${tid}`);
          localStorage.removeItem('active_teacher_id');
          localStorage.removeItem('teacher_id');
          localStorage.removeItem('teacher_session');
          window.location.href = '/';
        }}
        className="bg-rose-950/90 hover:bg-rose-900 text-rose-300 border border-rose-700/60 font-semibold text-xs px-3 py-2 rounded-lg whitespace-nowrap text-center"
      >
        Log Out
      </button>
    </div>
  </div>
</div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-[#111827] border border-gray-800 p-6 rounded-xl shadow-md">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-200">Subjects Assigned</h3>
                <p className="text-2xl font-black mt-2 text-amber-400">{teacherProfile.subjects.length}</p>
                <div className="text-xs text-gray-300 mt-2 flex flex-wrap gap-1">
                  {teacherProfile.subjects && teacherProfile.subjects.length > 0 ? (
                    teacherProfile.subjects.map((sub, i) => (
                      <span key={i} className="bg-amber-900/40 text-amber-300 px-3 py-1 rounded text-xs border border-amber-700/50">
                        {sub}
                      </span>
                    ))
                  ) : (
                    <p className="text-xs text-gray-400 italic">No subjects assigned yet by administrator.</p>
                  )}
                </div>
              </div>
              
              <div className="bg-[#111827] border border-gray-800 p-6 rounded-xl shadow-md">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400">Section</h3>
                <p className="text-2xl font-black mt-2 text-white">{teacherProfile.section}</p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4">
              <div className="flex justify-between items-center border-b border-slate-200 pb-3">
    <h3 className="text-sm font-extrabold uppercase tracking-tight text-slate-900">
      My Class Schedule & Timetable
    </h3>
    <button 
      onClick={downloadTimetable}
      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-3.5 py-1.5 rounded-xl font-bold shadow-sm transition-all active:scale-95"
    >
      Download Timetable
    </button>
  </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
    <table className="w-full text-left text-xs text-slate-800">
      <thead className="bg-slate-900 text-white uppercase font-bold tracking-wider">
        <tr>
          <th className="p-3.5 border-b border-r border-slate-800">Subject</th>
          <th className="p-3.5 border-b border-r border-slate-800">Class Form</th>
          <th className="p-3.5 border-b border-r border-slate-800">Day</th>
          <th className="p-3.5 border-b border-slate-800">Time Slot</th>
        </tr>
      </thead>
                  <tbody className="divide-y divide-gray-800">
                    {(() => {
                        const scheduledEntries = Object.entries(teacherProfile?.schedules || {}).flatMap(([sub, rows]) =>
                          (Array.isArray(rows) ? rows : [])
                            .filter((row) => row.day && row.day !== 'Not Allocated Yet')
                            .map((row, rIdx) => ({ sub, row, rIdx }))
                        );
                        return scheduledEntries.length > 0 ? (
                          scheduledEntries.map(({ sub, row, rIdx }) => (
                            <tr key={`${sub}-${rIdx}`} className="hover:bg-slate-50 transition-colors">
                              <td className="p-3.5 border-r border-b border-slate-200 font-extrabold text-slate-900">{sub}</td>
                              <td className="p-3.5 border-r border-b border-slate-200 text-slate-800 font-bold">{row.className || row.classLevel}</td>
                              <td className="p-3.5 border-r border-b border-slate-200 text-slate-600 font-medium">{row.day}</td>
                              <td className="p-3.5 border-b border-slate-200 font-mono text-emerald-700 font-bold">
                                {row.startTime && row.endTime ? `${row.startTime} - ${row.endTime}` : (row.startTime || 'Time TBD')}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="4" className="p-6 text-center text-gray-500 italic">
                              No schedule allocated yet. Your assigned classes are active—check back once the administrator allocates your timetable.
                            </td>
                          </tr>
                        );
                      })()}
                  </tbody>
                </table>
              </div>
{/* Mobile Card List View for Timetable */}
             {/* Mobile Matrix Table View */}
              <div className="block md:hidden">
                {(() => {
                 const schedules = Object.fromEntries(
                          Object.entries(teacherProfile?.schedules || {})
                            .map(([sub, rows]) => [
                              sub,
                              (Array.isArray(rows) ? rows : []).filter(
                                (r) => r.day && r.day !== 'Not Allocated Yet'
                              ),
                            ])
                            .filter(([, rows]) => rows.length > 0)
                        );
                  const subjects = Object.keys(schedules);
                  const allClasses = Array.from(
                    new Set(
                      Object.values(schedules)
                        .flat()
                        .map((slot) => slot.className)
                        .filter(Boolean)
                    )
                  );

                  if (subjects.length === 0 || allClasses.length === 0) {
                    return (
                      <div className="p-6 text-center text-slate-500 italic bg-white rounded-xl border border-slate-200 text-xs">
                        No schedule allocated yet. Your assigned classes are active—check back once the administrator allocates your timetable.
                      </div>
                    );
                  }

                  return (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
                      <table className="w-full text-center text-xs border-collapse min-w-[480px]">
                        <thead>
                          <tr className="bg-slate-900 text-white font-extrabold uppercase text-[10px] tracking-wider">
                            <th className="p-2.5 border-b border-r border-slate-800 text-left w-32 bg-slate-950 text-slate-100 sticky left-0 z-10 shadow-r">
                              Subjects
                            </th>
                            {allClasses.map((cls) => (
                              <th key={cls} className="p-2.5 border-b border-r border-slate-800 last:border-r-0 min-w-[110px]">
                                {cls}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 bg-white">
                          {subjects.map((sub) => {
                            const subSlots = schedules[sub] || [];
                            return (
                              <tr key={sub} className="hover:bg-slate-50/60">
                                <td className="p-2.5 border-r border-slate-200 text-left font-black text-slate-900 bg-slate-50 text-[11px] sticky left-0 z-10 shadow-r">
                                  {sub}
                                </td>
                                {allClasses.map((cls) => {
                                  const matchedSlot = subSlots.find((s) => s.className === cls);
                                  return (
                                    <td key={cls} className="p-2 border-r border-slate-200 last:border-r-0 align-middle">
                                      {matchedSlot ? (
                                        <div className="border border-emerald-700 bg-emerald-50 rounded-lg p-1.5 text-center shadow-2xs">
                                          <div className="text-[11px] font-black text-emerald-900">
                                            {matchedSlot.day}
                                          </div>
                                          <div className="text-[10px] font-mono font-extrabold text-emerald-700 mt-0.5">
                                            {matchedSlot.startTime} - {matchedSlot.endTime}
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-slate-300 font-bold text-xs">—</span>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
              </div>
            </div>
        )}

        {/* LESSON NOTES & TEST BANK TAB */}
        {activeTab === 'notes_tests' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-emerald-900 text-white shadow-md">
              <div className="flex items-center gap-2">
                <button
                  onClick={saveDocumentToDevice}
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-emerald-600 hover:bg-emerald-500 transition-colors shadow-sm"
                >
                  💾 Save to Phone
                </button>
                <button
                  onClick={syncDraftToSupabase}
                  disabled={isSyncingToSupabase}
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-amber-600 hover:bg-amber-500 transition-colors shadow-sm disabled:opacity-50"
                >
                  {isSyncingToSupabase ? 'Syncing...' : '☁️ Sync to Cloud'}
                </button>
                {lastSavedTime && (
                  <span className="text-[11px] text-emerald-200 font-mono italic ml-2">
                    {lastSavedTime}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={exportToWord}
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-blue-700 hover:bg-blue-600 transition-colors shadow-sm"
                >
                  📄 Export .DOC
                </button>
                <button
                  onClick={exportToText}
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-slate-700 hover:bg-slate-600 transition-colors shadow-sm"
                >
                  📝 Export .TXT
                </button>
                <button
                  onClick={triggerPrintPDF}
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-slate-800 hover:bg-slate-700 transition-colors shadow-sm"
                >
                  🖨️ Print / PDF
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-900 border border-slate-800 shadow-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Document Type</label>
                <select
                  value={selectedDocType}
                  onChange={(e) => setSelectedDocType(e.target.value)}
                  className="w-full bg-slate-800 text-white text-xs rounded-lg p-2.5 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="note">📚 Lesson Note / Coverage Plan</option>
                  <option value="test">📝 Test / Exam / Quiz Paper</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Subject</label>
                <select
                  value={selectedSubjectForAction}
                  onChange={(e) => setSelectedSubjectForAction(e.target.value)}
                  className="w-full bg-slate-800 text-white text-xs rounded-lg p-2.5 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  {teacherProfile?.subjects?.map((sub) => (
                    <option key={sub} value={sub}>{sub}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Assigned Class</label>
                <select
                  value={selectedClassForAction}
                  onChange={(e) => setSelectedClassForAction(e.target.value)}
                  className="w-full bg-slate-800 text-white text-xs rounded-lg p-2.5 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
                >
                  {assignedClassesForSubject?.map((cls) => (
                    <option key={cls} value={cls}>{cls}</option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-300 mb-1">Document Title / Topic</label>
                <input
                  type="text"
                  placeholder="e.g. Chapter 3: Quadratic Equations & Applications..."
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="w-full bg-slate-800 text-white text-sm rounded-lg p-2.5 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            {selectedSubjectForAction && (
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    ⚡ {selectedSubjectForAction} Quick Tools
                  </span>
                  <span className="text-[10px] text-slate-400 italic">
                    Click any item to insert directly into document content
                  </span>
                </div>

                {['math', 'physics', 'chemistry', 'mechanical'].includes(getSubjectToolConfig(selectedSubjectForAction).category) && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(getSubjectToolConfig(selectedSubjectForAction).category === 'math' ? [
                      '√x', 'x²', 'xⁿ', '∫', '∑', 'π', 'θ', '±', '≠', '≤', '≥', '∞', 'f(x)', 'lim'
                    ] : getSubjectToolConfig(selectedSubjectForAction).category === 'physics' ? [
                      'F = ma', 'V = IR', 'E = mc²', 'v = u + at', 's = ut + ½at²', 'P = VI', 'λ', 'Ω', 'μ', 'ρ'
                    ] : [
                      'H₂O', 'CO₂', 'H₂SO₄', 'NaCl', 'O₂', 'N₂', 'pH', 'mol/L', 'ΔH', '⇌'
                    ]).map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setDocContent(prev => prev + ' ' + item)}
                        className="px-2.5 py-1 text-xs font-mono font-medium rounded bg-slate-800 text-amber-300 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                )}

                {getSubjectToolConfig(selectedSubjectForAction).showAccents && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800">
                    {['é', 'è', 'ê', 'ë', 'à', 'â', 'ù', 'û', 'î', 'ï', 'ô', 'ç', 'œ', '«', '»'].map((char, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setDocContent(prev => prev + char)}
                        className="px-2.5 py-1 text-xs font-semibold rounded bg-slate-800 text-emerald-300 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors"
                      >
                        {char}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="p-4 sm:p-6 rounded-xl bg-slate-900 border border-slate-800 space-y-4 shadow-inner">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  ✍️ Document Editor Canvas
                </span>
                <button
                  type="button"
                  onClick={() => setShowCanvas(!showCanvas)}
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-indigo-700 hover:bg-indigo-600 text-white transition-colors shadow-sm flex items-center gap-1.5 active:scale-95"
                >
                  🎨 {showCanvas ? 'Hide Canvas' : 'Attach Diagram'}
                </button>
              </div>

              <textarea
                rows={12}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Type lesson note body, questions, exam instructions, or pasted text here..."
                className="w-full p-3 sm:p-4 text-xs sm:text-sm font-sans bg-slate-950 text-slate-100 rounded-lg border border-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/50 leading-relaxed resize-y min-h-[250px] sm:min-h-[350px]"
              />
            </div>

            {showCanvas && (
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                    🎨 Interactive Diagram / Canvas
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={clearCanvas}
                      className="px-2.5 py-1 text-xs rounded bg-red-900/40 text-red-300 hover:bg-red-800/60 border border-red-800/50 transition-colors"
                    >
                      🗑️ Clear Canvas
                    </button>
                    <button
                      type="button"
                      onClick={saveCanvasDrawing}
                      className="px-2.5 py-1 text-xs rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow-sm transition-colors"
                    >
                      💾 Attach Drawing
                    </button>
                  </div>
                </div>

                <div className="border border-slate-700 rounded-lg bg-white overflow-hidden touch-none">
                  <canvas
                    ref={canvasRef}
                    width={600}
                    height={250}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                    className="w-full h-[200px] sm:h-[250px] cursor-crosshair block"
                  />
                </div>
              </div>
            )}

            {savedLocalDocs.length > 0 && (
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  📁 Saved Local Drafts on Device ({savedLocalDocs.length})
                </h4>
                <div className="divide-y divide-slate-800 max-h-48 overflow-y-auto pr-1">
                  {savedLocalDocs.map((doc) => (
                    <div key={doc.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="truncate">
                        <p className="font-semibold text-amber-400 truncate">{doc.title || 'Untitled Document'}</p>
                        <p className="text-[10px] text-slate-400">
                          {doc.subject} • {doc.className} • {doc.type === 'note' ? 'Lesson Note' : 'Test/Exam'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openLocalDocument(doc)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 transition-colors whitespace-nowrap active:scale-95"
                      >
                        📖 Open Draft
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* LESSON LOGS & PROGRESSION TAB */}
        {activeTab === 'progression' && (
          <div className="space-y-6">
            <div className="bg-[#2D5A27]/20 border-2 border-[#2D5A27] p-4 rounded-xl flex items-center justify-between gap-4 animate-pulse">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🔔</span>
                <div>
                  <h4 className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                    Active Timetable Reminder System Enabled
                  </h4>
                  <p className="text-xs text-gray-200 mt-0.5">
                    Reminders trigger every 3 hours post-lesson for <strong className="text-white">{teacherProfile?.name || 'Teacher'}</strong>. 
                    Unfilled slots lock permanently as <span className="text-red-400 font-bold uppercase">Absent</span> after 24 hours.
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-[#111827] border border-gray-800 p-6 rounded-xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <span>📄</span> Lesson Logs & Progression
                </h2>
                <p className="text-xs text-gray-400 mt-1">
                  Record daily covered topics. Missed slots lock after 24 hours and are marked ABSENT.
                </p>
              </div>
            </div>

            <div className="bg-[#1f2937] border border-gray-700 p-4 rounded-xl space-y-3">
              <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider">Select Class & Subject Sheet</h3>
              <div className="flex flex-wrap gap-2">
                {teacherProfile?.schedules && Object.keys(teacherProfile.schedules).length > 0 ? (
                  Object.entries(teacherProfile.schedules).map(([sub, rows]) => {
                    const uniqueClassRows = Array.from(
                      new Map(rows.map((item) => [item.className, item])).values()
                    );

                    return uniqueClassRows.map((row, rIdx) => {
                      const isSelected = selectedClassLog?.className === row.className && selectedClassLog?.subject === sub;
                      return (
                        <button
                          key={`${sub}-${row.className}-${rIdx}`}
                          onClick={() => setSelectedClassLog({ className: row.className, subject: sub, schedule: row })}
                          className={`text-xs font-bold px-3 py-2 rounded-lg transition-all border shadow-sm flex items-center gap-1.5 ${
                            isSelected
                              ? 'bg-amber-500 text-black border-amber-400 scale-105 ring-2 ring-amber-300'
                              : 'bg-[#2D5A27] hover:bg-[#1E3E1A] text-white border-emerald-600'
                          }`}
                        >
                          <span>{row.className}</span>
                          <span className={isSelected ? 'text-black/80 font-extrabold' : 'text-emerald-200'}>({sub})</span>
                        </button>
                      );
                    });
                  })
                ) : (
                  <p className="text-xs text-gray-400 italic">No assigned classes found to generate log sheets.</p>
                )}
              </div>
            </div>

            {/* Continuous Progression Sheet Feed Container */}
            <div className="bg-[#FDFBF7] border-2 border-[#2D5A27] rounded-xl p-3 md:p-5 text-gray-900 shadow-xl space-y-6">
              {selectedClassLog ? (
                <>
                  <div className="flex flex-col md:flex-row md:items-center justify-between border-b-2 border-[#2D5A27]/20 pb-3 gap-2">
                    <div>
                      <h3 className="text-sm md:text-base font-black text-[#2D5A27] uppercase tracking-wide">
                        {selectedClassLog.className} — {selectedClassLog.subject}
                      </h3>
                      <p className="text-xs text-gray-600 font-medium mt-0.5">
                        Scheduled Slot: <span className="font-bold text-[#2D5A27]">{selectedClassLog.schedule?.day || 'Flexible'}</span>
                      </p>
                    </div>
                    <span className="self-start md:self-auto bg-[#2D5A27] text-white text-[10px] md:text-[11px] font-bold px-3 py-1 rounded-full uppercase tracking-wider">
                      Active Logging Period
                    </span>
                  </div>

                  <div className="bg-white border border-emerald-800/30 p-3 md:p-5 rounded-lg shadow-sm space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-[#2D5A27] uppercase tracking-wider">
                          Lesson Title <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Chapter 3: Elasticity of Demand"
                          value={lessonTitle}
                          onChange={(e) => setLessonTitle(e.target.value)}
                          className="w-full text-xs md:text-sm p-2.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#2D5A27] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-[#2D5A27] uppercase tracking-wider">
                          Expected Learning Outcome
                        </label>
                        <textarea
                          rows={2}
                          placeholder="By the end of this lesson, students should be able to:&#10;1. Define price elasticity&#10;2. Calculate coefficient values using standard formulas"
                          value={learningOutcome}
                          onChange={(e) => setLearningOutcome(e.target.value)}
                          className="w-full text-xs md:text-sm p-2.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#2D5A27] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-[#2D5A27] uppercase tracking-wider">
                        Today's Lesson Content & Remarks <span className="text-red-500">*</span>
                      </label>
                      <textarea
                        rows={4}
                        value={lessonText}
                        onChange={(e) => setLessonText(e.target.value)}
                        placeholder="Enter key concepts covered, formulas ($E=mc^2$), or notes..."
                        className="w-full text-xs md:text-sm p-2.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#2D5A27] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-bold text-[#2D5A27] uppercase tracking-wider">
                        Homework / Project Assigned
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Exercises 1-5 on page 42 (Submission: Friday)"
                        value={homeworkProject}
                        onChange={(e) => setHomeworkProject(e.target.value)}
                        className="w-full text-xs md:text-sm p-2.5 border border-gray-300 rounded-md focus:ring-2 focus:ring-[#2D5A27] focus:outline-none"
                      />
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        onClick={handleSaveLessonLog}
                        disabled={isSavingLog}
                        className="w-full md:w-auto bg-[#2D5A27] hover:bg-[#1e3d1a] text-white font-bold text-xs md:text-sm px-5 py-2.5 rounded-lg shadow transition-all duration-150 flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {isSavingLog ? 'Saving...' : '💾 Save Lesson Entry'}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 space-y-3">
                    <h4 className="text-xs font-black text-[#2D5A27] uppercase tracking-wider">
                      Continuous Progression Record History
                    </h4>

                    <div className="space-y-3">
                      {logsList && logsList.length > 0 ? (
                        logsList.map((log, idx) => (
                          <div key={log.id || idx} className="bg-white border border-emerald-900/15 p-4 rounded-xl shadow-sm space-y-3 hover:border-[#2D5A27] transition-all">
                            <div className="flex flex-wrap justify-between items-start border-b border-gray-100 pb-2 gap-2">
                              <div>
                                <span className="text-[11px] font-bold text-gray-500">
                                  📅 {new Date(log.logged_at || log.created_at || Date.now()).toLocaleDateString()} at {new Date(log.logged_at || log.created_at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                                <h5 className="text-sm font-black text-[#2D5A27] mt-0.5">
                                  {log.lesson_title || 'Untitled Lesson'}
                                </h5>
                              </div>
                              
                              <div className="flex items-center gap-2">
                                <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase">
                                  {log.status || 'SUBMITTED'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLessonTitle(log.lesson_title || '');
                                    setLearningOutcome(log.learning_outcome || '');
                                    setLessonText(log.lesson_content || log.lesson_covered || log.content || '');
                                    setHomeworkProject(log.homework_project || '');
                                    setEditingLogId(log.id);
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className="text-[10px] bg-amber-500 hover:bg-amber-600 text-white font-bold px-2.5 py-1 rounded transition"
                                >
                                  ✏️ Edit
                                </button>
                              </div>
                            </div>

                            {log.learning_outcome && log.learning_outcome !== 'N/A' && (
                              <div className="bg-emerald-50/70 border border-emerald-200/60 p-2.5 rounded-lg text-xs text-emerald-950">
                                <strong className="block text-[10px] uppercase tracking-wider font-bold text-[#2D5A27] mb-0.5">
                                   Expected Learning Outcome:
                                </strong>
                                <p className="whitespace-pre-wrap leading-relaxed">{log.learning_outcome}</p>
                              </div>
                            )}

                            <div className="text-xs text-gray-800 leading-relaxed">
                              <strong className="block text-[10px] uppercase tracking-wider font-bold text-gray-500 mb-0.5">
                                📖 Lesson Content & Remarks:
                              </strong>
                              <p className="whitespace-pre-wrap">{log.lesson_content || log.lesson_covered || log.content}</p>
                            </div>

                            {log.homework_project && log.homework_project !== 'None assigned' && (
                              <div className="bg-amber-50 border border-amber-200 p-2.5 rounded-lg text-xs text-amber-950">
                                <strong className="block text-[10px] uppercase tracking-wider font-bold text-amber-900 mb-0.5">
                                  📝 Homework / Project Assigned:
                                </strong>
                                <p>{log.homework_project}</p>
                              </div>
                            )}

                            <div className="text-[11px] text-gray-500 italic pt-1 border-t border-gray-100">
                              💬 Supervisor Remark: <span className="text-gray-700">{log.supervisor_remark || 'No remark yet'}</span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="bg-white p-6 rounded-xl text-center text-xs text-gray-400 italic border border-gray-200">
                          No prior logs submitted for this class yet. Entries logged above will flow here continuously.
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-8 text-center space-y-2">
                  <span className="text-3xl">👈</span>
                  <p className="text-xs font-bold text-[#2D5A27] uppercase tracking-wider">
                    Select a Class & Subject Sheet Above
                  </p>
                  <p className="text-xs text-gray-600">
                    Click any green class badge at the top to open its active daily log form and past progression history.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ATTENDANCE TAB */}
        {activeTab === 'attendance' && (
          <div className="bg-slate-800/90 border border-slate-700 p-3 sm:p-6 rounded-xl w-full max-w-full shadow-2xl space-y-6">
            <h2 className="text-lg font-bold text-white border-b border-slate-700 pb-3">Class Attendance — {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' })}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1">Select Subject</label>
                <select 
                  value={selectedSubjectForAction}
                  onChange={(e) => {
                    setClassStudents([]);
                    setSelectedSubjectForAction(e.target.value);
                  }}
                  className="w-full bg-[#1f2937] bg-slate-900 border border-slate-700 rounded-lg p-3 text-sm text-amber-300 font-bold"
                >
                  {teacherProfile.subjects.map((sub, i) => (
                    <option key={i} value={sub}>{sub}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1">Select Class / Form</label>
                <select
                  value={selectedClassForAction}
                  onChange={(e) => {
                    setClassStudents([]);
                    setSelectedClassForAction(e.target.value);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg p-3 text-sm text-white"
                >
                  {assignedClassesForSubject && assignedClassesForSubject.length > 0 ? (
                    assignedClassesForSubject.map((cls, i) => (
                      <option key={i} value={cls}>{cls}</option>
                    ))
                  ) : (
                    <option value="">No Classes Assigned</option>
                  )}
                </select>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <h3 className="text-sm font-bold text-gray-300">Student Roll Call for {selectedClassForAction}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-gray-300 border border-gray-700">
                  <thead className="bg-[#1f2937] text-gray-400 uppercase font-semibold">
                    <tr>
                      <th className="p-3 border border-gray-700">ID</th>
                      <th className="p-3 border border-gray-700">Student Name</th>
                      <th className="p-3 border border-gray-700">Unique Code</th>
                      <th className="p-3 border border-gray-700 text-center">Attendance Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800">
                    {visibleStudents.map((stu, index) => {
                        const currentStatus = attendanceRecords[stu.id] || 'Present';
                        return (
                          <tr key={stu.id} className="hover:bg-slate-800/50 border-b border-slate-700/60 transition-colors">
                            <td className="p-2.5 border border-slate-700 font-mono text-slate-300 text-center text-xs font-bold w-10">
                              {index + 1}
                            </td>
                            <td className="p-2.5 border border-slate-700 font-semibold text-white text-xs whitespace-normal min-w-[130px]">
                              {stu.fullName || stu.full_name || stu.name}
                            </td>
                            <td className="p-2.5 border border-slate-700 font-mono text-xs whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-[11px] text-emerald-300 font-semibold tracking-wide inline-block shadow-sm">
                                {stu.unique_code || stu.matricule || stu.id || '-'}
                              </span>
                            </td>
                            <td className="p-2.5 border border-slate-700 text-center whitespace-nowrap">
                              <div className="inline-flex rounded-md overflow-hidden border border-slate-600 shadow-sm bg-slate-900">
                                {['Present', 'Absent', 'Late'].map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => handleAttendanceChange(stu.id, st)}
                                    className={`px-2.5 py-1 text-[11px] font-bold transition-all active:scale-95 ${
                                      currentStatus === st
                                        ? st === 'Present' ? 'bg-emerald-600 text-white shadow-inner' : st === 'Absent' ? 'bg-rose-600 text-white shadow-inner' : 'bg-amber-500 text-slate-950 shadow-inner'
                                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    
                  </tbody>
                </table>
              </div>
            </div>

            <button 
              onClick={submitAttendance}
              className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold py-3 rounded-lg shadow-lg"
            >
              Submit Attendance Record
            </button>
          </div>
        )}

        {/* GRADES & MARKS TAB */}
        {activeTab === 'grades' && (
          <div className="bg-[#111827] rounded-xl border border-gray-800 p-4 sm:p-6 w-full max-w-full overflow-hidden shadow-lg space-y-6">
            <div className="mb-6">
  {/* Top Row: French Editorial Header + Gold-Trimmed Context Pill */}
  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-gray-800/80">
    <div className="min-w-0 flex-1">
      <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-300 text-[11px] font-semibold uppercase tracking-widest mb-2">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
        Academic Assessment Portal
      </div>
      <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
        Fill Student Marks
      </h2>
    </div>

    {/* Gold-Accented Subject & Class Badge */}
    <div className="inline-flex flex-wrap items-center gap-2.5 bg-gradient-to-r from-[#1a2234] to-[#1f2937] px-4 py-2.5 rounded-xl border border-amber-500/30 shadow-[0_0_20px_rgba(245,158,11,0.08)] self-start lg:self-center shrink-0">
      <span className="text-xs sm:text-sm font-bold text-amber-300 tracking-wide">
        {selectedSubjectForAction || 'No Subject Assigned'}
      </span>
      <span className="text-amber-500/40 font-light">|</span>
      <span className="text-xs sm:text-sm font-medium text-gray-200">
        {selectedClassForAction || 'No Class Assigned'}
      </span>
    </div>
  </div>

  {/* Bottom Tier: Full-Width Emerald Instruction Callout */}
  <div className="mt-4 rounded-xl bg-gradient-to-r from-emerald-950/50 via-emerald-900/20 to-transparent border border-emerald-500/25 border-l-4 border-l-emerald-400 p-4 shadow-inner">
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
        ✦
      </div>
      <div className="space-y-1.5 text-xs sm:text-sm text-gray-300 leading-relaxed">
        <p className="font-semibold text-emerald-300 tracking-wide uppercase text-[11px]">
          Submission & Department Guidelines
        </p>
        <ul className="space-y-1 text-gray-300/95">
          <li>
            <strong className="text-white font-semibold">Technical & Commercial Specialties:</strong>{' '}
            If you teach a specialty subject, select the specific <span className="text-emerald-300 font-medium">Trade / Specialty</span> first to load your students.
          </li>
          <li>
            <strong className="text-white font-semibold">Instant Report Card Sync:</strong>{' '}
            Verify all scores carefully before submitting—once submitted, marks go straight to <span className="text-emerald-300 font-medium">School Administrators</span> and update <span className="text-emerald-300 font-medium">Student Report Cards</span> immediately.
          </li>
        </ul>
      </div>
    </div>
  </div>
</div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Select Term
                </label>
                <select
                  value={selectedTerm}
                  onChange={(e) => setSelectedTerm(e.target.value)}
                    className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-sm text-amber-100 font-bold focus:outline-none"
                >
                  <option value="Term 1">Term 1 (Seq 1 & 2)</option>
                  <option value="Term 2">Term 2 (Seq 3 & 4)</option>
                  <option value="Term 3">Term 3 (Seq 5 & 6)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Select Subject
                </label>
                <select
                  value={selectedSubjectForAction}
                  onChange={(e) => {
                    setClassStudents([]);
                    setSelectedSubjectForAction(e.target.value);
                  }}
                  className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-sm text-amber-100 font-bold focus:outline-none"
                >
                  {teacherProfile?.subjects && teacherProfile.subjects.length > 0 ? (
                    teacherProfile.subjects.map((sub, i) => (
                      <option key={i} value={sub}>{sub}</option>
                    ))
                  ) : (
                    <option value="">No Subjects Assigned</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Select Class / Form
                </label>
                <select
                  value={selectedClassForAction}
                  onChange={(e) => {
                    setClassStudents([]);
                    setSelectedClassForAction(e.target.value);
                  }}
                  className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-sm text-amber-100 font-bold focus:outline-none"
                >
                  {assignedClassesForSubject && assignedClassesForSubject.length > 0 ? (
                    assignedClassesForSubject.map((cls, i) => (
                      <option key={i} value={cls}>{cls}</option>
                    ))
                  ) : (
                    <option value="">No Classes Assigned</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Select Trade / Series
                </label>
                {(() => {
                  const isLowerClass = Array.isArray(assignedTradesForClass) && assignedTradesForClass.length === 1 && assignedTradesForClass[0] === 'N/A';
                  return (
                    <select
                      value={isLowerClass ? 'ALL' : selectedTrade}
                      onChange={(e) => setSelectedTrade(e.target.value)}
                      disabled={isLowerClass}
                      className={`w-full border border-gray-700 rounded-lg p-3 text-sm font-bold focus:outline-none transition-all ${
                        isLowerClass
                          ? 'bg-gray-800 text-gray-500 cursor-not-allowed border-gray-800'
                          : 'bg-[#1f2937] text-amber-100'
                      }`}
                    >
                      {isLowerClass ? (
                        <option value="ALL">N/A - General Stream</option>
                      ) : (
                        <>
                          <option value="ALL">All Trades / Series</option>
                          {Array.isArray(assignedTradesForClass) && assignedTradesForClass.map((t, idx) => {
                            const codeVal = typeof t === 'string' ? t : t.code;
                            const displayVal = typeof t === 'string' ? t : (t.name ? `${t.code} - ${t.name}` : t.code);
                            return (
                              <option key={idx} value={codeVal}>
                                {displayVal}
                              </option>
                            );
                          })}
                        </>
                      )}
                    </select>
                  );
                })()}
              </div>
            </div>

            {(!selectedClassForAction || !selectedSubjectForAction) ? (
              <div className="text-center py-10 px-4 bg-[#1a2234] rounded-lg border border-dashed border-gray-700">
                <p className="text-amber-400 text-sm font-semibold">No Active Class or Subject Assigned</p>
                <p className="text-gray-400 text-xs mt-1">
                  Once the school administrator assigns your subjects and classes, they will appear here automatically.
                </p>
              </div>
            ) : (
              <>
                {(() => {
                  const activeKeys = getActiveSeqKeys ? getActiveSeqKeys(selectedTerm) : {
                    key1: selectedTerm === 'Term 2' ? 'seq3' : selectedTerm === 'Term 3' ? 'seq5' : 'seq1',
                    key2: selectedTerm === 'Term 2' ? 'seq4' : selectedTerm === 'Term 3' ? 'seq6' : 'seq2',
                    label1: selectedTerm === 'Term 2' ? 'SEQ 3' : selectedTerm === 'Term 3' ? 'SEQ 5' : 'SEQ 1',
                    label2: selectedTerm === 'Term 2' ? 'SEQ 4' : selectedTerm === 'Term 3' ? 'SEQ 6' : 'SEQ 2',
                  };
                  const { key1, key2, label1, label2 } = activeKeys;

                  const calculateSeqAverage = (seqKey) => {
                    const keyName = seqKey.endsWith('_mark') ? seqKey : `${seqKey}_mark`;
                    const marks = classStudents
                      .map(s => parseFloat(marksRecords[s.id]?.[keyName]))
                      .filter(m => !isNaN(m));
                    if (marks.length === 0) return '-';
                    const avg = marks.reduce((acc, curr) => acc + curr, 0) / marks.length;
                    return avg.toFixed(1);
                  };

                  const calculatePassPercentage = (seqKey) => {
                    const keyName = seqKey.endsWith('_mark') ? seqKey : `${seqKey}_mark`;
                    const marks = classStudents
                      .map(s => parseFloat(marksRecords[s.id]?.[keyName]))
                      .filter(m => !isNaN(m));
                    if (marks.length === 0) return '-';
                    const passed = marks.filter(m => m >= 10).length;
                    return ((passed / marks.length) * 100).toFixed(0);
                  };

                  const getDynamicTermScore = (studentId, k1, k2) => {
                    const sMarks = marksRecords[studentId] || {};
                    const key1Name = k1.endsWith('_mark') ? k1 : `${k1}_mark`;
                    const key2Name = k2.endsWith('_mark') ? k2 : `${k2}_mark`;

                    const val1 = parseFloat(sMarks[key1Name]);
                    const val2 = parseFloat(sMarks[key2Name]);

                    const has1 = !isNaN(val1);
                    const has2 = !isNaN(val2);

                    if (has1 && has2) return ((val1 + val2) / 2).toFixed(2);
                    if (has1) return val1.toFixed(2);
                    if (has2) return val2.toFixed(2);
                    return '-';
                  };

                  const getRankOrdinal = (n) => {
                    const s = ["th", "st", "nd", "rd"];
                    const v = n % 100;
                    return s[(v - 20) % 10] || s[v] || s[0];
                  };

                  const getDynamicRankMap = (k1, k2) => {
                    if (!Array.isArray(visibleStudents) || visibleStudents.length === 0) return {};

                    const scores = visibleStudents.map(student => {
                      const ts = getDynamicTermScore(student.id, k1, k2);
                      return {
                        id: student.id,
                        score: ts !== '-' ? parseFloat(ts) : -1
                      };
                    });

                    scores.sort((a, b) => b.score - a.score);

                    const rankMap = {};
                    let currentRank = 1;

                    scores.forEach((item, index) => {
                      if (item.score === -1) {
                        rankMap[item.id] = '-';
                      } else {
                        if (index > 0 && item.score < scores[index - 1].score) {
                          currentRank = index + 1;
                        }
                        rankMap[item.id] = `${currentRank}${getRankOrdinal(currentRank)}`;
                      }
                    });

                    return rankMap;
                  };

                  return (
                    <div className="hidden md:block overflow-x-auto rounded-lg border border-[#0f5231] bg-[#0f5231] shadow-xl mt-4">
                      {isMarkEntryAuthorized ? (
                        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 p-3 rounded-lg mb-4 text-xs font-bold flex items-center justify-between">
                          <span>📢 NOTICE: Your account is AUTHORIZED for student marks entry and submission.</span>
                          <span className="bg-emerald-500/20 px-2 py-0.5 rounded text-[10px] text-emerald-300">AUTHORIZED</span>
                        </div>
                      ) : (
                        <div className="bg-rose-500/10 border border-rose-500/30 text-rose-400 p-3 rounded-lg mb-4 text-xs font-bold flex items-center justify-between">
                          <span>🔒 NOTICE: Marks entry for your account is currently FROZEN by Admin.</span>
                          <span className="bg-rose-500/20 px-2 py-0.5 rounded text-[10px] text-rose-300">FROZEN</span>
                        </div>
                      )}
                      <table className="w-full text-left text-sm border-collapse">
                        <thead>
                          <tr className="bg-[#134e35] text-white">
                            <th rowSpan="2" className="p-3 border-r border-emerald-900/40 w-12 text-center font-bold align-middle">
                              Nº
                            </th>
                            <th rowSpan="2" className="p-3 border-r border-emerald-900/40 font-bold text-center align-middle">
                              unique_code
                            </th>
                            <th rowSpan="2" className="p-3 border-r border-emerald-900/40 font-bold align-middle">
                              Student Name
                            </th>
                            <th rowSpan="2" className="p-3 border-r border-emerald-900/40 font-bold text-center align-middle">
                              Trade / Series
                            </th>
                            <th colSpan="2" className="p-3 border-b border-emerald-900/40 text-center font-bold bg-[#134e35]">
                              <div className="text-base font-extrabold">{selectedSubjectForAction || 'Subject'}</div>
                            </th>
                            <th rowSpan="2" className="p-3 border-l border-emerald-900/40 text-center font-bold align-middle bg-[#0f3d29]">
                              Term Score
                            </th>
                            <th rowSpan="2" className="p-3 border-l border-emerald-900/40 text-center font-bold align-middle bg-[#0f3d29]">
                              Rank
                            </th>
                          </tr>
                          <tr className="bg-[#134e35] text-white text-xs font-bold uppercase tracking-wider">
                            <th className="p-2 border-t border-r border-emerald-900/40 text-center w-28">{label1}</th>
                            <th className="p-2 border-t border-emerald-900/40 text-center w-28">{label2}</th>
                          </tr>
                        </thead>
                        {(() => {
                          const rankMap = getDynamicRankMap(key1, key2);
                          return (
                            <tbody className="divide-y divide-emerald-900/30 bg-[#063321] text-white">
                              {visibleStudents && visibleStudents.length > 0 ? (
                                visibleStudents.map((student, idx) => {
                                  const studentMarks = marksRecords[student.id] || {};
                                  const calculatedScore = getDynamicTermScore(student.id, key1, key2);
                                  const calculatedRank = rankMap[student.id] || '-';

                                  return (
                                    <tr key={student.id || student.unique_code || idx} className="hover:bg-[#0b422c] transition-colors">
                                      <td className="p-3 border-r border-emerald-900/40 text-center font-bold text-gray-300">{idx + 1}</td>
                                      <td className="p-3 border-r border-emerald-900/40 text-center font-mono text-emerald-300 text-xs">{student.unique_code || student.matricule || '-'}</td>
                                      <td className="p-3 border-r border-emerald-900/40 font-extrabold text-white">{student.full_name || student.fullName || student.name}</td>
                                      <td className="p-3 border-r border-emerald-900/40 text-center text-xs font-semibold text-amber-200">
                                        {student.trades_series || student.trade_series || student.series || student.trade || '-'}
                                      </td>
                                      <td className="p-2 border-r border-emerald-900/40 text-center w-28">
                                        <input
                                          type="number"
                                          step="0.25"
                                          min="0"
                                          max="20"
                                          disabled={!isMarkEntryAuthorized}
                                          value={studentMarks[key1] ?? ''}
                                          onChange={(e) => handleMarkChange(student.id, key1, e.target.value)}
                                          className="w-full text-center font-bold text-sm bg-slate-900 border border-slate-700 rounded p-1.5 text-emerald-300 focus:outline-none focus:border-amber-400 disabled:opacity-50"
                                          placeholder="-"
                                        />
                                      </td>
                                      <td className="p-2 border-r border-emerald-900/40 text-center w-28">
                                        <input
                                          type="number"
                                          step="0.25"
                                          min="0"
                                          max="20"
                                          disabled={!isMarkEntryAuthorized}
                                          value={studentMarks[key2] ?? ''}
                                          onChange={(e) => handleMarkChange(student.id, key2, e.target.value)}
                                          className="w-full text-center font-bold text-sm bg-slate-900 border border-slate-700 rounded p-1.5 text-emerald-300 focus:outline-none focus:border-amber-400 disabled:opacity-50"
                                          placeholder="-"
                                        />
                                      </td>
                                      <td className="p-3 border-l border-emerald-900/40 text-center font-bold text-amber-300 bg-[#0b3d28]">{calculatedScore}</td>
                                      <td className="p-3 border-l border-emerald-900/40 text-center font-bold text-emerald-200 bg-[#0b3d28]">{calculatedRank}</td>
                                    </tr>
                                  );
                                })
                              ) : (
                                <tr>
                                  <td colSpan="8" className="p-6 text-center text-emerald-200 italic">
                                    No enrolled students found for {selectedClassForAction || 'this class'}.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          );
                        })()}
                        {classStudents && classStudents.length > 0 && (
                          <tfoot className="bg-[#0b192c] text-white font-medium text-xs">
                            <tr className="border-t border-emerald-900/40">
                              <td colSpan="4" className="p-2.5 text-right pr-4 font-bold text-gray-300">
                                Subject Average (/20):
                              </td>
                              <td className="p-2 text-center text-amber-400 font-bold border-r border-emerald-900/40">
                                {calculateSeqAverage(key1)}
                              </td>
                              <td className="p-2 text-center text-amber-400 font-bold border-r border-emerald-900/40">
                                {calculateSeqAverage(key2)}
                              </td>
                              <td className="p-2 text-center text-amber-400 font-bold border-r border-emerald-900/40">
                                {(() => {
                                  if (!Array.isArray(classStudents) || classStudents.length === 0) return '-';
                                  const scores = classStudents
                                    .map(s => parseFloat(getDynamicTermScore(s.id, key1, key2)))
                                    .filter(s => !isNaN(s));
                                  if (scores.length === 0) return '-';
                                  return (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1);
                                })()}
                              </td>
                              <td className="p-2 text-center text-gray-400">-</td>
                            </tr>

                            <tr className="border-t border-emerald-900/40">
                              <td colSpan="4" className="p-2.5 text-right pr-4 font-bold text-gray-300">
                                Passed (% ≥ 10/20):
                              </td>
                              <td className="p-2 text-center text-emerald-400 font-bold border-r border-emerald-900/40">
                                {calculatePassPercentage(key1)}%
                              </td>
                              <td className="p-2 text-center text-emerald-400 font-bold border-r border-emerald-900/40">
                                {calculatePassPercentage(`${key2}_mark`)}%
                              </td>
                              <td className="p-2 text-center text-emerald-400 font-bold border-r border-emerald-900/40">
                                {(() => {
                                  if (!Array.isArray(classStudents) || classStudents.length === 0) return '-';
                                  const scores = classStudents
                                    .map(s => parseFloat(getDynamicTermScore(s.id, key1, key2)))
                                    .filter(s => !isNaN(s));
                                  if (scores.length === 0) return '-';
                                  const passed = scores.filter(s => s >= 10).length;
                                  return `${((passed / scores.length) * 100).toFixed(0)}%`;
                                })()}
                              </td>
                              <td className="p-2 text-center text-gray-400">-</td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  );
                })()}

                {/* MOBILE VIEW FOR MARKS & GRADES */}
                {(() => {
                  const activeKeys = getActiveSeqKeys ? getActiveSeqKeys(selectedTerm) : {
                    key1: selectedTerm === 'Term 2' ? 'seq3' : selectedTerm === 'Term 3' ? 'seq5' : 'seq1',
                    key2: selectedTerm === 'Term 2' ? 'seq4' : selectedTerm === 'Term 3' ? 'seq6' : 'seq2',
                    label1: selectedTerm === 'Term 2' ? 'SEQ 3' : selectedTerm === 'Term 3' ? 'SEQ 5' : 'SEQ 1',
                    label2: selectedTerm === 'Term 2' ? 'SEQ 4' : selectedTerm === 'Term 3' ? 'SEQ 6' : 'SEQ 2',
                  };
                  const { key1, key2, label1, label2 } = activeKeys;

                  const getDynamicTermScore = (studentId, k1, k2) => {
                    const sMarks = marksRecords[studentId] || {};
                    const key1Name = k1.endsWith('_mark') ? k1 : `${k1}_mark`;
                    const key2Name = k2.endsWith('_mark') ? k2 : `${k2}_mark`;

                    const val1 = parseFloat(sMarks[key1Name]);
                    const val2 = parseFloat(sMarks[key2Name]);

                    const has1 = !isNaN(val1);
                    const has2 = !isNaN(val2);

                    if (has1 && has2) return ((val1 + val2) / 2).toFixed(2);
                    if (has1) return val1.toFixed(2);
                    if (has2) return val2.toFixed(2);
                    return '-';
                  };

                  const getRankOrdinal = (n) => {
                    const s = ["th", "st", "nd", "rd"];
                    const v = n % 100;
                    return s[(v - 20) % 10] || s[v] || s[0];
                  };

                  const getDynamicRankMap = (k1, k2) => {
                    if (!Array.isArray(visibleStudents) || visibleStudents.length === 0) return {};

                    const scores = visibleStudents.map(student => {
                      const ts = getDynamicTermScore(student.id, k1, k2);
                      return {
                        id: student.id,
                        score: ts !== '-' ? parseFloat(ts) : -1
                      };
                    });

                    scores.sort((a, b) => b.score - a.score);

                    const rankMap = {};
                    let currentRank = 1;

                    scores.forEach((item, index) => {
                      if (item.score === -1) {
                        rankMap[item.id] = '-';
                      } else {
                        if (index > 0 && item.score < scores[index - 1].score) {
                          currentRank = index + 1;
                        }
                        rankMap[item.id] = `${currentRank}${getRankOrdinal(currentRank)}`;
                      }
                    });

                    return rankMap;
                  };

                  const rankMap = getDynamicRankMap(key1, key2);

                  return (
                    <div className="block md:hidden space-y-4 mt-4">
                      {isMarkEntryAuthorized ? (
                        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 p-3 rounded-lg text-xs font-bold flex items-center justify-between">
                          <span>📢 AUTHORIZED: Mark entry active.</span>
                          <span className="bg-emerald-500/20 px-2 py-0.5 rounded text-[10px] text-emerald-300">AUTHORIZED</span>
                        </div>
                      ) : (
                        <div className="bg-rose-500/10 border border-rose-500/30 text-rose-400 p-3 rounded-lg text-xs font-bold flex items-center justify-between">
                          <span>🔒 FROZEN: Marks entry locked by Admin.</span>
                          <span className="bg-rose-500/20 px-2 py-0.5 rounded text-[10px] text-rose-300">FROZEN</span>
                        </div>
                      )}

                      {visibleStudents && visibleStudents.length > 0 ? (
                        visibleStudents.map((student, idx) => {
                          const studentMarks = marksRecords[student.id] || {};
                          const calculatedScore = getDynamicTermScore(student.id, key1, key2);
                          const calculatedRank = rankMap[student.id] || '-';

                          return (
                            <div key={student.id || idx} className="w-full bg-[#FAF6EE] border border-slate-300 rounded-none p-3 shadow-sm my-1">
                              <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2 pb-2 border-b border-slate-800">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[11px] font-bold text-slate-500">#{idx + 1}</span>
                                 <span className="font-bold text-xs text-emerald-900">{student.full_name || student.fullName || student.name}</span>                                  
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-800/60 text-[10px] font-semibold text-emerald-300">
                                    <span className="text-emerald-500 font-bold">Trade/Series: </span>
                                    {student.trades_series || student.trade_series || student.series || student.trade || student.speciality || student.specialty || student.option || '-'}
                                  </span>

                                  <span className="px-1.5 py-0.5 rounded bg-amber-950/80 border border-amber-800/60 text-[10px] font-bold text-amber-400">
                                    Rank: {calculatedRank}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-950/80 border border-indigo-800/60 text-[10px] font-bold text-indigo-300">
                                    Score: {calculatedScore}
                                  </span>
                                </div>

                                <span className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-800 font-mono text-[10px] text-slate-300">
                                  {student.unique_code || student.matricule || student.id || '-'}
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2"> 
                                <div className="bg-white p-2 rounded border border-slate-300 shadow-sm">
                                  <label className="block text-[11px] font-bold text-emerald-400 mb-1">{label1}</label>
                                  <input
                                    type="number"
                                    step="0.25"
                                    min="0"
                                    max="20"
                                    disabled={!isMarkEntryAuthorized}
                                    value={studentMarks[key1] ?? ''}
                                    onChange={(e) => handleMarkChange(student.id, key1, e.target.value)}
                                    className="w-full text-center font-extrabold text-xs bg-slate-900 border border-slate-700 rounded p-1 text-white focus:outline-none focus:border-emerald-500 disabled:opacity-50 disabled:bg-slate-950"
                                    placeholder="-"
                                  />
                                </div>

                                <div className="bg-white p-2 rounded border border-slate-300 shadow-sm">
                                  <label className="block text-[11px] font-bold text-emerald-400 mb-1">{label2}</label>
                                  <input
                                    type="number"
                                    step="0.25"
                                    min="0"
                                    max="20"
                                    disabled={!isMarkEntryAuthorized}
                                    value={studentMarks[key2] ?? ''}
                                    onChange={(e) => handleMarkChange(student.id, key2, e.target.value)}
                                    className="w-full text-center font-extrabold text-xs bg-slate-900 border border-slate-700 rounded p-1 text-white focus:outline-none focus:border-emerald-500 disabled:opacity-50 disabled:bg-slate-950"
                                    placeholder="-"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="p-4 text-center text-xs text-slate-400 italic bg-slate-900 rounded-lg border border-slate-800">
                          No students enrolled in {selectedClassForAction || 'this class'}.
                        </div>
                      )}
                    </div>
                  );
                })()}

                {successBanner && (
  <div
    onClick={() => setSuccessBanner(null)}
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
  >
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full max-w-md bg-[#064e3b] border-2 border-[#10b981] rounded-2xl p-5 shadow-2xl text-emerald-100 flex items-start gap-3"
    >
      <div className="text-3xl">&#9989;</div>
      <div className="flex-1">
        <h4 className="font-extrabold text-base text-white mb-1">
          Submission Successful
        </h4>
        <p className="text-sm leading-relaxed text-emerald-200">{successBanner}</p>
        <p className="text-[11px] text-emerald-300/80 mt-2">Auto-closing in 4 seconds...</p>
      </div>
      <button
        type="button"
        onClick={() => setSuccessBanner(null)}
        className="text-emerald-300 hover:text-white font-bold text-xl px-1"
      >
        &times;
      </button>
    </div>
  </div>
)}

                <div className="mt-6 pt-4 border-t border-gray-800 flex justify-end">
                  <button
                    type="button"
                    onClick={submitMarks}
                    disabled={!isMarkEntryAuthorized}
                    className="w-full sm:w-auto bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-6 py-3 rounded-lg transition-all active:scale-95 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Upload & Submit Scores
                  </button>
                </div>
              </>
            )}
          </div>
        )}
{/* PRE-MOCK & MOCK MARKS TAB (/100) */}
        {activeTab === 'mock_grades' && (
          <div className="bg-[#111827] rounded-xl border border-gray-800 p-4 sm:p-6 w-full max-w-full overflow-hidden shadow-lg space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-gray-800/80">
              <div>
                <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-300 text-[11px] font-semibold uppercase tracking-widest mb-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
                  GCE / CAP / Probatoire / Baccalauréat Mock Portal (/100)
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                  Fill Pre-Mock & Mock Marks (Scored on 100)
                </h2>
              </div>

              <div className="inline-flex flex-wrap items-center gap-2.5 bg-gradient-to-r from-[#1a2234] to-[#1f2937] px-4 py-2.5 rounded-xl border border-amber-500/30">
                <span className="text-xs sm:text-sm font-bold text-amber-300">{selectedMockExamType}</span>
                <span className="text-amber-500/40">|</span>
                <span className="text-xs sm:text-sm font-bold text-emerald-300">{selectedSubjectForAction || 'No Subject'}</span>
                <span className="text-amber-500/40">|</span>
                <span className="text-xs sm:text-sm font-medium text-gray-200">{selectedClassForAction || 'No Exam Class'}</span>
              </div>
            </div>

            {/* Instructions: Total Marks over 100 + Co-Teacher Single-Entry Notice */}
            <div className="rounded-xl bg-amber-950/60 border border-amber-500/40 border-l-4 border-l-amber-400 p-4 text-xs sm:text-sm text-amber-100 space-y-1.5">
              <p className="font-extrabold text-amber-300 uppercase tracking-wide text-[11px]">
                📢 Important Instructions — Total Marks Over 100 & Co-Teacher Notice
              </p>
              <ul className="list-disc pl-5 space-y-1 text-amber-100/95">
                <li>
                  <strong>Enter Total Marks Over 100:</strong> Fill each candidate&apos;s total score out of <strong>100</strong> (e.g. <code>68</code>, <code>74.5</code>). Saved marks go directly into the school&apos;s Mock/Pre-Mock database and appear immediately on the Administrator&apos;s sheet.
                </li>
                <li>
                  <strong>Co-Teacher Duplicate Prevention:</strong> If <strong>2 or 3 teachers</strong> teach <strong>{selectedSubjectForAction || 'this subject'}</strong> in the same examination class, <strong>only ONE teacher should fill and submit the marks</strong> to avoid duplicate or overwritten entries.
                </li>
              </ul>
            </div>

            {/* Admin Freeze / Authorization Status */}
            {isMarkEntryAuthorized ? (
              <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 p-3 rounded-lg text-xs font-bold flex items-center justify-between">
                <span>📢 NOTICE: Your account is AUTHORIZED for Pre-Mock / Mock marks entry (/100).</span>
                <span className="bg-emerald-500/20 px-2 py-0.5 rounded text-[10px] text-emerald-300">AUTHORIZED</span>
              </div>
            ) : (
              <div className="bg-rose-500/10 border border-rose-500/30 text-rose-400 p-3 rounded-lg text-xs font-bold flex items-center justify-between">
                <span>🔒 FROZEN: Mark entry for your account has been FROZEN by Admin. Pre-Mock & Mock entry is locked.</span>
                <span className="bg-rose-500/20 px-2 py-0.5 rounded text-[10px] text-rose-300">FROZEN</span>
              </div>
            )}

            {/* Selectors */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Examination Type
                </label>
                <select
                  value={selectedMockExamType}
                  onChange={(e) => setSelectedMockExamType(e.target.value)}
                  className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-sm text-amber-200 font-bold focus:outline-none"
                >
                  <option value="PRE_MOCK">PRE-MOCK (/100)</option>
                  <option value="MOCK">MOCK (/100)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Select Subject
                </label>
                <select
                  value={selectedSubjectForAction}
                  onChange={(e) => {
                    setClassStudents([]);
                    setSelectedSubjectForAction(e.target.value);
                  }}
                  className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-sm text-amber-100 font-bold focus:outline-none"
                >
                  {(teacherProfile?.subjects || []).map((sub, i) => (
                    <option key={i} value={sub}>{sub}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Examination Class
                </label>
                <select
                  value={selectedClassForAction}
                  onChange={(e) => {
                    setClassStudents([]);
                    setSelectedClassForAction(e.target.value);
                  }}
                  className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-sm text-amber-100 font-bold focus:outline-none"
                >
                  {examClassesForSelectedSubject.length > 0 ? (
                    examClassesForSelectedSubject.map((cls, i) => (
                      <option key={i} value={cls}>{cls}</option>
                    ))
                  ) : (
                    <option value="">No Exam Class for This Subject</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">
                  Trade / Series
                </label>
                <select
                  value={selectedTrade}
                  onChange={(e) => setSelectedTrade(e.target.value)}
                  className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-sm text-amber-100 font-bold focus:outline-none"
                >
                  <option value="ALL">All Trades / Series</option>
                  {Array.isArray(assignedTradesForClass) &&
                    assignedTradesForClass
                      .filter((t) => t !== 'N/A')
                      .map((t, idx) => {
                        const codeVal = typeof t === 'string' ? t : t.code;
                        const displayVal = typeof t === 'string' ? t : (t.name ? `${t.code} - ${t.name}` : t.code);
                        return (
                          <option key={idx} value={codeVal}>{displayVal}</option>
                        );
                      })}
                </select>
              </div>
            </div>

            {examClassesForSelectedSubject.length === 0 ? (
              <div className="text-center py-8 px-4 bg-[#1a2234] rounded-lg border border-dashed border-gray-700 text-xs text-gray-300">
                No examination class (Form 4/5, Year 4/5, Lower/Upper Sixth) is assigned for <strong>{selectedSubjectForAction}</strong>. Switch subjects above to select an examination class.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-lg border border-[#0f5231] bg-[#0f5231] shadow-xl">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#134e35] text-white text-xs uppercase tracking-wider">
                        <th className="p-3 border-r border-emerald-900/40 w-12 text-center">Nº</th>
                        <th className="p-3 border-r border-emerald-900/40 text-center">Matricule / Code</th>
                        <th className="p-3 border-r border-emerald-900/40">Student Name</th>
                        <th className="p-3 border-r border-emerald-900/40 text-center">Trade / Series</th>
                        <th className="p-3 border-r border-emerald-900/40 text-center w-36">
                          {selectedMockExamType} (/100)
                        </th>
                        
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-900/30 bg-[#063321] text-white">
                      {isLoadingMockMarks ? (
                        <tr>
                          <td colSpan="6" className="p-6 text-center text-emerald-200">Loading {selectedMockExamType} sheet...</td>
                        </tr>
                      ) : visibleStudents && visibleStudents.length > 0 ? (
                        visibleStudents.map((student, idx) => {
                          const rawScore = mockMarksRecords[student.id] ?? '';
                          
                          return (
                            <tr key={student.id || idx} className="hover:bg-[#0b422c] transition-colors">
                              <td className="p-3 border-r border-emerald-900/40 text-center font-bold text-gray-300">{idx + 1}</td>
                              <td className="p-3 border-r border-emerald-900/40 text-center font-mono text-emerald-300 text-xs">
                                {student.unique_code || student.matricule || '-'}
                              </td>
                              <td className="p-3 border-r border-emerald-900/40 font-extrabold text-white">
                                {student.full_name || student.fullName || student.name}
                              </td>
                              <td className="p-3 border-r border-emerald-900/40 text-center text-xs font-semibold text-amber-200">
                                {student.trades_series || student.trade_series || student.series || student.trade || '-'}
                              </td>
                              <td className="p-2 border-r border-emerald-900/40 text-center">
                                <input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max="100"
                                  disabled={!isMarkEntryAuthorized}
                                  value={rawScore}
                                  onChange={(e) => handleMockMarkChange(student.id, e.target.value)}
                                  placeholder="0 - 100"
                                  className="w-full text-center font-bold text-sm bg-slate-900 border border-slate-700 rounded p-1.5 text-emerald-300 focus:outline-none focus:border-amber-400 disabled:opacity-50"
                                />
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan="5" className="p-6 text-center text-emerald-200 italic">
                            No enrolled students found for {selectedClassForAction}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {mockSuccessBanner && (
  <div
    onClick={() => setMockSuccessBanner(null)}
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
  >
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full max-w-md bg-[#064e3b] border-2 border-[#10b981] rounded-2xl p-5 shadow-2xl text-emerald-100 flex items-start gap-3"
    >
      <div className="text-3xl">&#9989;</div>
      <div className="flex-1">
        <h4 className="font-extrabold text-base text-white mb-1">
          {selectedMockExamType} Marks Uploaded
        </h4>
        <p className="text-sm leading-relaxed text-emerald-200">{mockSuccessBanner}</p>
        <p className="text-[11px] text-emerald-300/80 mt-2">Auto-closing in 4 seconds...</p>
      </div>
      <button
        type="button"
        onClick={() => setMockSuccessBanner(null)}
        className="text-emerald-300 hover:text-white font-bold text-xl px-1"
      >
        &times;
      </button>
    </div>
  </div>
)}
                <div className="pt-4 border-t border-gray-800 flex justify-end">
                  <button
                    type="button"
                    onClick={submitMockMarks}
                    disabled={!isMarkEntryAuthorized}
                    className="w-full sm:w-auto bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-6 py-3 rounded-lg transition-all active:scale-95 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Upload & Submit {selectedMockExamType} Marks (/100)
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {/* PROFILE TAB */}
        {activeTab === 'profile' && (
          <div className="bg-[#111827] border border-gray-800 p-8 rounded-xl max-w-2xl mx-auto shadow-2xl space-y-6">
            <h2 className="text-lg font-bold text-white border-b border-gray-800 pb-3">Teacher Professional Credentials & ID</h2>

            <div className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Full Name</label>
                <input type="text" value={teacherProfile.name} disabled className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-gray-300" />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Teacher ID</label>
                <div className="flex gap-2">
                  <input type="text" value={teacherProfile.teacher_id || ''} disabled className="w-full bg-[#1f2937] border border-amber-500/50 rounded-lg p-3 font-mono text-amber-300 font-bold" />
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(teacherProfile.teacher_id || ''); 
                      alert('Teacher ID copied!');
                    }}
                    className="bg-amber-600 hover:bg-amber-500 text-white px-4 rounded-lg font-bold text-xs"
                  >
                    Copy ID
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Email Address</label>
                  <input type="text" value={teacherProfile.email} disabled className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-gray-300" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Contact Phone</label>
                  <input type="text" value={teacherProfile.phone} disabled className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-gray-300" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Place of Residence</label>
                <input type="text" value={teacherProfile.residence} disabled className="w-full bg-[#1f2937] border border-gray-700 rounded-lg p-3 text-gray-300" />
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="text-center py-6 text-xs text-gray-500 border-t border-gray-800 mt-12">
        App conceived by Norbert Che Nsuh - 682491189
      </footer>
    </div>
  );
}