'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import { getCurrentAcademicYear } from '../../../lib/academicYear';
import { TECHNICAL_COMMERCIAL_CATALOG, COMMERCIAL_TRADE_SERIES } from '../../admin-dashboard/page';

function getOrdinalSuffix(i) {
  if (!i || isNaN(i)) return '—';
  const j = i % 10, k = i % 100;
  if (j === 1 && k !== 11) return i + "st";
  if (j === 2 && k !== 12) return i + "nd";
  if (j === 3 && k !== 13) return i + "rd";
  return i + "th";
}

function getOrdinalTermWord(termNumber) {
  switch (Number(termNumber)) {
    case 1: return 'First Term';
    case 2: return 'Second Term';
    case 3: return 'Third Term';
    default: return `Term ${termNumber}`;
  }
}

function getTermSequenceLabels(termStr) {
  const num = Number(String(termStr || '1').replace(/[^0-9]/g, '')) || 1;
  if (num === 2) return { firstLabel: 'Seq 3', secondLabel: 'Seq 4', termNum: 2 };
  if (num === 3) return { firstLabel: 'Seq 5', secondLabel: 'Seq 6', termNum: 3 };
  return { firstLabel: 'Seq 1', secondLabel: 'Seq 2', termNum: 1 };
}

function isAdvancedCommercialClass(clsStr) {
  const c = String(clsStr || '').toLowerCase().trim();
  return (
    c.includes('sixth') ||
    c.includes('lower 6') ||
    c.includes('upper 6') ||
    c.includes('l6') ||
    c.includes('u6') ||
    c.includes('advanced') ||
    c.includes('year 5')
  );
}

function calculateGrade(score, isSixthForm) {
  if (score === undefined || score === null || isNaN(Number(score))) return '—';
  const pct = Number(score) * 5;

  if (isSixthForm) {
    if (pct >= 75) return 'A';
    if (pct >= 65) return 'B';
    if (pct >= 55) return 'C';
    if (pct >= 45) return 'D';
    if (pct >= 40) return 'E';
    if (pct >= 30) return 'O';
    return 'F';
  } else {
    if (pct >= 80) return 'A';
    if (pct >= 61) return 'B';
    if (pct >= 50) return 'C';
    if (pct >= 40) return 'D';
    if (pct >= 30) return 'E';
    return 'U';
  }
}

function isPassingGrade(grade, isSixthForm) {
  if (!grade || grade === '—') return null;
  if (isSixthForm) {
    return ['A', 'B', 'C', 'D', 'E'].includes(grade);
  }
  return ['A', 'B', 'C'].includes(grade);
}

// 9/20 and above = blue rank for Intermediate/O-Level; 8/20 (40% Grade E) and above = blue rank for Advanced/Sixth Form
function isPassingRankScore(score, isSixthForm) {
  if (score === undefined || score === null || isNaN(Number(score))) return null;
  const val = Number(score);
  return isSixthForm ? val >= 8 : val >= 9;
}

function normalizeClass(cls) {
  if (!cls) return '';
  return cls.toLowerCase().replace(/\(.*?\)/g, '').trim();
}

function cleanDivisionLabel(rawDiv) {
  if (!rawDiv) return '';
  return String(rawDiv)
    .replace(/\bdivi+s?ion\b/gi, '')
    .trim();
}

function parseValidMark(val) {
  if (val === undefined || val === null || String(val).trim() === '') return NaN;
  const num = Number(val);
  return isNaN(num) ? NaN : num;
}

function extractTermSequencesFromRow(match, termNum) {
  if (!match) return { seq1: NaN, seq2: NaN };

  if (termNum === 2) {
    return {
      seq1: parseValidMark(match.seq3_mark ?? match.sequence_3 ?? match.seq3 ?? match.seq_3),
      seq2: parseValidMark(match.seq4_mark ?? match.sequence_4 ?? match.seq4 ?? match.seq_4)
    };
  }
  if (termNum === 3) {
    return {
      seq1: parseValidMark(match.seq5_mark ?? match.sequence_5 ?? match.seq5 ?? match.seq_5),
      seq2: parseValidMark(match.seq6_mark ?? match.sequence_6 ?? match.seq6 ?? match.seq_6)
    };
  }
  return {
    seq1: parseValidMark(match.seq1_mark ?? match.sequence_1 ?? match.seq1 ?? match.seq_1),
    seq2: parseValidMark(match.seq2_mark ?? match.sequence_2 ?? match.seq2 ?? match.seq_2)
  };
}

function getScoreEntryValues(entry) {
  if (entry === undefined || entry === null) {
    return { seq1: NaN, seq2: NaN, termScore: NaN };
  }
  if (typeof entry === 'object') {
    return {
      seq1: parseValidMark(entry.seq1),
      seq2: parseValidMark(entry.seq2),
      termScore: parseValidMark(entry.termScore)
    };
  }
  return {
    seq1: NaN,
    seq2: NaN,
    termScore: parseValidMark(entry)
  };
}

// ==============================================================================
// INDEXEDDB HELPERS FOR FULL OFFLINE CACHING
// ==============================================================================
const openCommercialReportsDB = () => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      resolve(null);
      return;
    }
    const request = window.indexedDB.open('ClassLogsBulkCommercialDB', 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('commercial_reports')) {
        db.createObjectStore('commercial_reports');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
};

const getIDBCache = async (key) => {
  try {
    const db = await openCommercialReportsDB();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction('commercial_reports', 'readonly');
      const store = tx.objectStore('commercial_reports');
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
};

const setIDBCache = async (key, val) => {
  try {
    const db = await openCommercialReportsDB();
    if (!db) return;
    const tx = db.transaction('commercial_reports', 'readwrite');
    const store = tx.objectStore('commercial_reports');
    store.put(val, key);
  } catch (e) {
    // Silent catch
  }
};

// Image to Base64 converter for Vector PDF Logo Support
const getBase64ImageFromUrl = async (imageUrl) => {
  if (!imageUrl) return null;
  try {
    const res = await fetch(imageUrl, { mode: 'cors' });
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch (e) {
    return null;
  }
};

export default function BulkTechnicalCommercialReportCard({
  isOpen,
  onClose,
  activeClass = 'Form One Commercial (F1COM)',
  activeTrade = 'ALL',
  activeTerm = 'Term 1',
  schoolInfo = {},
  onTrackChange = () => {}
}) {
  const [selectedClass, setSelectedClass] = useState(activeClass || 'Form One Commercial (F1COMS)');
  const [selectedTrade, setSelectedTrade] = useState(
    activeTrade && !activeTrade.startsWith('Term') ? activeTrade : 'ALL'
  );
  const [selectedTerm, setSelectedTerm] = useState(
    activeTrade && activeTrade.startsWith('Term') ? activeTrade : (activeTerm || 'Term 1')
  );
  const [selectedTrack, setSelectedTrack] = useState('commercial');
  const [viewMode, setViewMode] = useState('all');
  const [currentIndex, setCurrentIndex] = useState(0);

  // Per-school, per-student highlighted (excluded from print) subjects state
  const [hiddenSubjectsMap, setHiddenSubjectsMap] = useState({});

  const [studentsList, setStudentsList] = useState([]);
  const [subjectsList, setSubjectsList] = useState([]);
  const [rawProcessedDataMap, setRawProcessedDataMap] = useState({});
  const [schoolData, setSchoolData] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const currentAcademicYear = useMemo(() => getCurrentAcademicYear(), []);
  const { firstLabel: seqFirstLabel, secondLabel: seqSecondLabel, termNum: currentTermNum } = useMemo(
    () => getTermSequenceLabels(selectedTerm),
    [selectedTerm]
  );

  const effectiveSchoolId = useMemo(() => {
    if (typeof window !== 'undefined') {
      return (
        schoolInfo?.school_id ||
        schoolInfo?.id ||
        schoolInfo?.active_school_id ||
        localStorage.getItem('active_school_id') ||
        localStorage.getItem('school_id') ||
        localStorage.getItem('user_school_id') ||
        ''
      );
    }
    return schoolInfo?.school_id || schoolInfo?.id || schoolInfo?.active_school_id || '';
  }, [schoolInfo]);

  const hiddenStorageKey = useMemo(() => {
    if (!effectiveSchoolId || !selectedTerm) return null;
    return `classlogs_hidden_commercial_subjects_${effectiveSchoolId}_${selectedTerm}`;
  }, [effectiveSchoolId, selectedTerm]);

  useEffect(() => {
    if (!hiddenStorageKey || typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(hiddenStorageKey);
      setHiddenSubjectsMap(saved ? JSON.parse(saved) : {});
    } catch (e) {
      setHiddenSubjectsMap({});
    }
  }, [hiddenStorageKey]);

  const toggleHighlightSubject = useCallback((studentId, subjectName) => {
    if (!studentId || !subjectName) return;
    const cleanSub = subjectName.toLowerCase().trim();
    setHiddenSubjectsMap((prev) => {
      const existing = prev[studentId] || [];
      const isAlreadyHidden = existing.includes(cleanSub);
      const updatedList = isAlreadyHidden
        ? existing.filter((s) => s !== cleanSub)
        : [...existing, cleanSub];

      const nextMap = { ...prev };
      if (updatedList.length > 0) {
        nextMap[studentId] = updatedList;
      } else {
        delete nextMap[studentId];
      }

      if (hiddenStorageKey && typeof window !== 'undefined') {
        try {
          localStorage.setItem(hiddenStorageKey, JSON.stringify(nextMap));
        } catch (e) {
          // Safe fallback if storage quota is full
        }
      }
      return nextMap;
    });
  }, [hiddenStorageKey]);

  useEffect(() => {
    if (isOpen) {
      setSelectedTrack('commercial');
      if (activeClass) setSelectedClass(activeClass);
      if (activeTrade && !activeTrade.startsWith('Term')) {
        setSelectedTrade(activeTrade);
      } else {
        setSelectedTrade('ALL');
      }
      if (activeTerm) setSelectedTerm(activeTerm);
      else if (activeTrade && activeTrade.startsWith('Term')) setSelectedTerm(activeTrade);
      setCurrentIndex(0);
    }
  }, [isOpen, activeClass, activeTrade, activeTerm]);

  const availableTrades = useMemo(() => {
    return ['ALL', ...(COMMERCIAL_TRADE_SERIES || [])];
  }, []);

  const handleTrackSelect = (newTrack) => {
    setSelectedTrack('commercial');
    if (onTrackChange) {
      onTrackChange('commercial');
    }
  };

  // ==============================================================================
  // HIGH-SPEED MASTER FETCH & CALCULATION ENGINE (SAFE LOCALSTORAGE & INDEXEDDB CACHING)
  // ==============================================================================
  const fetchAndCalculateBulkData = useCallback(async () => {
    if (!isOpen || !effectiveSchoolId || !selectedClass) return;

    const cacheKey = `bc_cache_seqmark_${effectiveSchoolId}_${normalizeClass(selectedClass)}_${selectedTrade}_${selectedTerm}`;

    if (typeof window !== 'undefined') {
      let cachedData = null;
      try {
        cachedData = localStorage.getItem(cacheKey);
      } catch (e) {
        cachedData = null;
      }
      if (!cachedData) {
        cachedData = await getIDBCache(cacheKey);
      }
      if (cachedData) {
        try {
          const parsed = typeof cachedData === 'string' ? JSON.parse(cachedData) : cachedData;
          if (parsed.rawProcessedDataMap) {
            setSchoolData(parsed.schoolData || {});
            setStudentsList(parsed.studentsList || []);
            setSubjectsList(parsed.subjectsList || []);
            setRawProcessedDataMap(parsed.rawProcessedDataMap || {});
            setIsLoading(false);
          }
        } catch (e) {
          console.warn('Cache parsing error:', e);
        }
      } else {
        setIsLoading(true);
      }
    }

    try {
      if (effectiveSchoolId) {
        await supabase.rpc('set_active_school', { school_id: effectiveSchoolId });
      }

      let studentQuery = supabase
        .from('students')
        .select('*')
        .eq('school_id', effectiveSchoolId);

      let schoolQuery = supabase
        .from('school_details')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .maybeSingle();
      let coeffQuery = supabase
        .from('class_coefficients')
        .select('*')
        .eq('school_id', effectiveSchoolId);

      let teacherQuery = supabase
        .from('teachers')
        .select('*')
        .eq('school_id', effectiveSchoolId);

      const [schoolRes, allStudentsRes, coeffRes, teachersRes] = await Promise.all([
        schoolQuery,
        studentQuery.order('fullName', { ascending: true }),
        coeffQuery,
        teacherQuery
      ]);
      const fetchedSchoolData = schoolRes.data || {};
      const { data: assignedSchoolRow, error: assignedErr } = await supabase.from('assigned_schools').select('name').eq('school_id', effectiveSchoolId).maybeSingle();
const liveAssignedName = !assignedErr && assignedSchoolRow ? String(assignedSchoolRow.name || '').trim() : null;
fetchedSchoolData.name = liveAssignedName !== null ? liveAssignedName : (fetchedSchoolData.name || schoolData?.name || '');
      setSchoolData(fetchedSchoolData);

      const targetClassClean = normalizeClass(selectedClass);
      const targetClassExact = selectedClass.trim().toLowerCase();

      let filteredStudents = (allStudentsRes.data || []).filter((s) => {
        const sClassRaw = (s.classLevel || s.class_grade || s.class_level || s.class_name || s.class || '').trim().toLowerCase();
        const sClassNorm = normalizeClass(sClassRaw);
        return (
          sClassRaw === targetClassExact ||
          (sClassNorm && (sClassNorm === targetClassClean || sClassNorm.includes(targetClassClean) || targetClassClean.includes(sClassNorm)))
        );
      });

      if (selectedTrade && selectedTrade !== 'ALL' && selectedTrade !== 'N/A') {
        filteredStudents = filteredStudents.filter((s) => {
          const sTrade = (s.trades_series || s.series || s.trade || s.specialty || '').trim().toLowerCase();
          return sTrade === selectedTrade.trim().toLowerCase();
        });
      }

      setStudentsList(filteredStudents);

      if (filteredStudents.length === 0) {
        setSubjectsList([]);
        setRawProcessedDataMap({});
        setIsLoading(false);
        return;
      }

      const studentIds = filteredStudents.map((s) => s.id).filter(Boolean);
      const teachersData = teachersRes.data || [];
      const allCoeffRows = coeffRes.data || [];

      const isClassMatch = (rawCls) => {
        if (!rawCls) return false;
        const rawLower = String(rawCls).trim().toLowerCase();
        const norm = normalizeClass(rawLower);
        return (
          rawLower === targetClassExact ||
          (norm && (norm === targetClassClean || norm.includes(targetClassClean) || targetClassClean.includes(norm)))
        );
      };

      const matchesSubjectName = (candidateSub, targetSub) => {
        const a = String(candidateSub || '').toLowerCase().trim();
        const b = String(targetSub || '').toLowerCase().trim();
        if (!a || !b) return false;
        return a === b || a.includes(b) || b.includes(a);
      };

      const matchesTradeOrSeries = (candidateTrade, requiredTrade) => {
        if (!requiredTrade || requiredTrade === 'all' || requiredTrade === 'n/a') return true;
        const cand = String(candidateTrade || '').toLowerCase().trim();
        if (!cand) return true;
        return cand === requiredTrade || cand.includes(requiredTrade) || requiredTrade.includes(cand);
      };

      // STRICT CLASS-AWARE TEACHER LOOKUP (ONLY FOR THE SPECIFIC CLASS BEING VIEWED)
      const getTeacherForSubject = (subjectName, tradeOrSeriesName = null) => {
        if (!subjectName) return '—';
        const targetTrade = tradeOrSeriesName
          ? String(tradeOrSeriesName).toLowerCase().trim()
          : (selectedTrade && selectedTrade !== 'ALL' && selectedTrade !== 'N/A'
              ? String(selectedTrade).toLowerCase().trim()
              : null);

        const match = teachersData.find((t) => {
          let schedules = t.schedules || t.schedule || t.timetable || {};
          if (typeof schedules === 'string') {
            try { schedules = JSON.parse(schedules); } catch (e) { schedules = {}; }
          }
          if (schedules && typeof schedules === 'object') {
            for (const [key, slots] of Object.entries(schedules)) {
              if (matchesSubjectName(key, subjectName) && Array.isArray(slots)) {
                const hasMatchingSlot = slots.some((slot) => {
                  if (!slot || typeof slot !== 'object') return false;
                  const slotClass = slot.className || slot.classLevel || slot.class || slot.class_name || slot.class_grade || '';
                  const slotSub = slot.subject || slot.subject_name || key;
                  const slotTrade = slot.trades_series || slot.series || slot.trade || slot.specialty || slot.option || '';

                  if (!isClassMatch(slotClass)) return false;
                  if (!matchesSubjectName(slotSub, subjectName) && !matchesSubjectName(key, subjectName)) return false;
                  if (!matchesTradeOrSeries(slotTrade, targetTrade)) return false;
                  return true;
                });
                if (hasMatchingSlot) return true;
              }
            }
          }

          let assignments = t.assignments || t.class_assignments || t.assigned_classes || t.subject_assignments || [];
          if (typeof assignments === 'string') {
            try { assignments = JSON.parse(assignments); } catch (e) { assignments = []; }
          }
          if (Array.isArray(assignments) && assignments.length > 0) {
            const hasValidAssignment = assignments.some((item) => {
              if (!item || typeof item === 'string') return false;
              const itemSub = item.subject || item.subject_name || item.name || '';
              const itemClass = item.class || item.class_level || item.classLevel || item.class_name || item.class_grade || '';
              const itemTrade = item.trades_series || item.series || item.trade || item.specialty || item.option || '';

              if (!matchesSubjectName(itemSub, subjectName)) return false;
              if (!isClassMatch(itemClass)) return false;
              if (!matchesTradeOrSeries(itemTrade, targetTrade)) return false;
              return true;
            });
            if (hasValidAssignment) return true;
          }

          let teacherClasses = [];
          const directClassFields = [t.classLevel, t.class_level, t.class_name, t.class, t.class_grade];
          directClassFields.forEach((c) => {
            if (typeof c === 'string' && c.trim()) {
              c.split(',').forEach((part) => teacherClasses.push(part.trim()));
            }
          });

          const classArrayFields = [t.classes, t.teaching_classes, t.assigned_class_levels];
          classArrayFields.forEach((arr) => {
            let parsedArr = arr;
            if (typeof parsedArr === 'string') {
              try { parsedArr = JSON.parse(parsedArr); } catch (e) { parsedArr = parsedArr.split(','); }
            }
            if (Array.isArray(parsedArr)) {
              parsedArr.forEach((entry) => {
                if (typeof entry === 'string') {
                  teacherClasses.push(entry.trim());
                } else if (entry && typeof entry === 'object') {
                  const eClass = entry.class || entry.class_level || entry.classLevel || entry.class_name || entry.name || '';
                  const eSub = entry.subject || entry.subject_name || '';
                  if (eClass && !eSub) teacherClasses.push(eClass);
                }
              });
            }
          });

          const teachesThisSpecificClass = teacherClasses.some((clsEntry) => isClassMatch(clsEntry));
          if (!teachesThisSpecificClass) return false;

          const tTrade = t.trades_series || t.series || t.trade || t.specialty || '';
          if (!matchesTradeOrSeries(tTrade, targetTrade)) return false;

          let rawSubs = t.subjects || t.subject || t.assigned_subjects || [];
          if (typeof rawSubs === 'string') {
            try { rawSubs = JSON.parse(rawSubs); } catch (e) { rawSubs = rawSubs.split(','); }
          }
          if (Array.isArray(rawSubs)) {
            return rawSubs.some((s) => {
              if (typeof s === 'string') return matchesSubjectName(s, subjectName);
              if (s && typeof s === 'object') {
                const subName = s.subject || s.subject_name || s.name || '';
                const subClass = s.class || s.class_level || s.classLevel || s.class_name || '';
                if (!matchesSubjectName(subName, subjectName)) return false;
                if (subClass && !isClassMatch(subClass)) return false;
                return true;
              }
              return false;
            });
          }

          return false;
        });

        return match ? (match.name || match.fullName || match.full_name || '—') : '—';
      };

      const tradeCoeffMap = {};
      const orderedTradesSeen = [];

      allCoeffRows.forEach((row) => {
        const rClassRaw = (row.classLevel || row.class_level || row.class_name || row.class || '').trim().toLowerCase();
        const rClassNorm = normalizeClass(rClassRaw);
        const matchesRowClass =
          rClassRaw === targetClassExact ||
          (rClassNorm && (rClassNorm === targetClassClean || rClassNorm.includes(targetClassClean) || targetClassClean.includes(rClassNorm)));

        if (matchesRowClass) {
          const rTradeKey = String(
            row.trades_series || row.series || row.trade || row.specialty || 'default'
          ).trim().toLowerCase();

          let rawSubs = row.subject_coefficients;
          if (typeof rawSubs === 'string') {
            try { rawSubs = JSON.parse(rawSubs); } catch (e) { rawSubs = null; }
          }

          if (Array.isArray(rawSubs) && rawSubs.length > 0) {
            if (!orderedTradesSeen.includes(rTradeKey)) {
              orderedTradesSeen.push(rTradeKey);
            }
            tradeCoeffMap[rTradeKey] = rawSubs.map((item, idx) => {
              const sName = item.name || item.subject_name || item.subject_code || `Subject ${idx + 1}`;
              const coefVal = Number(item.coefficient || item.coeff || item.coef || item.weight || 1);
              const categoryVal = item.category || item.group || 'Commercial Subjects';
              const tradeForLookup = rTradeKey !== 'default' ? rTradeKey : null;

              return {
                id: item.id || `sub_${rTradeKey}_${idx}`,
                subject_name: sName,
                category: categoryVal,
                coefficient: coefVal,
                trade_key: rTradeKey,
                resolved_instructor: item.instructor || item.teacher_name || getTeacherForSubject(sName, tradeForLookup)
              };
            });
          }
        }
      });

      let loadedSubjects = [];
      if (selectedTrade && selectedTrade !== 'ALL' && selectedTrade !== 'N/A') {
        const tradeKey = selectedTrade.trim().toLowerCase();
        loadedSubjects = tradeCoeffMap[tradeKey] || tradeCoeffMap['default'] || Object.values(tradeCoeffMap)[0] || [];
      } else {
        const seenSubjectKeys = new Set();
        orderedTradesSeen.forEach((tKey) => {
          (tradeCoeffMap[tKey] || []).forEach((sub) => {
            const uniqueKey = `${tKey}::${sub.subject_name.toLowerCase().trim()}`;
            if (!seenSubjectKeys.has(uniqueKey)) {
              seenSubjectKeys.add(uniqueKey);
              loadedSubjects.push(sub);
            }
          });
        });
      }

      setSubjectsList(loadedSubjects);

      const termNumeric = selectedTerm.replace(/[^0-9]/g, '') || '1';
      const termNumInt = Number(termNumeric) || 1;

      let marksQuery = supabase
        .from('marks')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .in('student_id', studentIds);

      let feesQuery = supabase
        .from('school_fees')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .in('student_id', studentIds);

      let discQuery = supabase
        .from('student_term_summaries')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .in('student_id', studentIds);

      let remQuery = supabase
        .from('principal_notices')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .in('student_id', studentIds);

      let attQuery = supabase
        .from('attendance')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .in('student_id', studentIds);

      const [marksRes, feesRes, discRes, remRes, attRes] = await Promise.all([
        marksQuery,
        feesQuery,
        discQuery,
        remQuery,
        attQuery
      ]);

      const classMarksList = (marksRes.data || []).filter((m) => {
        if (m.term === undefined || m.term === null || String(m.term).trim() === '') return true;
        const mTerm = String(m.term).replace(/[^0-9]/g, '');
        return mTerm === String(termNumeric);
      });

      const baseStudentMap = {};

      filteredStudents.forEach((st) => {
        const sId = st.id;
        const sCode = st.unique_code || st.code || st.student_id;
        const stTrade = String(st.trades_series || st.series || st.trade || st.specialty || '').trim().toLowerCase();

        const stMarks = classMarksList.filter(
          (m) =>
            (sId && String(m.student_id) === String(sId)) ||
            (sCode && (m.unique_code === sCode || m.code === sCode))
        );

        const studentSubjects =
          (stTrade && tradeCoeffMap[stTrade]) ||
          (selectedTrade !== 'ALL' && loadedSubjects.length > 0 ? loadedSubjects : null) ||
          tradeCoeffMap['default'] ||
          loadedSubjects;

        const scoreMap = {};

        studentSubjects.forEach((sub) => {
          const subKey = sub.subject_name.toLowerCase().trim();
          const match = stMarks.find(
            (m) => (m.subject_name || m.subject_code || '').toLowerCase().trim() === subKey
          );

          let seq1 = NaN;
          let seq2 = NaN;
          let scoreVal = NaN;
          if (match) {
            const extracted = extractTermSequencesFromRow(match, termNumInt);
            seq1 = extracted.seq1;
            seq2 = extracted.seq2;

            const hasSeq1 = !isNaN(seq1);
            const hasSeq2 = !isNaN(seq2);

            if (hasSeq1 && hasSeq2) {
              scoreVal = (seq1 + seq2) / 2;
            } else if (hasSeq1) {
              scoreVal = seq1;
            } else if (hasSeq2) {
              scoreVal = seq2;
            } else {
              scoreVal = parseValidMark(match.term_score ?? match.score ?? match.mark ?? match.marks);
            }
          }

          if (!isNaN(scoreVal) || !isNaN(seq1) || !isNaN(seq2)) {
            scoreMap[subKey] = {
              seq1: !isNaN(seq1) ? seq1 : null,
              seq2: !isNaN(seq2) ? seq2 : null,
              termScore: !isNaN(scoreVal) ? scoreVal : null
            };
          }
        });

        const feeRec = (feesRes.data || []).find((f) => String(f.student_id) === String(sId) || (sCode && f.unique_code === sCode));
        const discRec = (discRes.data || []).find((d) => String(d.student_id) === String(sId) || (sCode && d.unique_code === sCode));
        const remRec = (remRes.data || []).find((r) => String(r.student_id) === String(sId) || (sCode && r.unique_code === sCode));

        let liveAbsences = 0;
        let liveTardiness = 0;

        const studentAttLogs = (attRes.data || []).filter((a) =>
          (sId && String(a.student_id) === String(sId)) ||
          (sCode && (a.unique_code === sCode || a.code === sCode))
        );

        studentAttLogs.forEach((rec) => {
          const stStat = String(rec.status || '').toLowerCase().trim();
          if (stStat === 'absent' || stStat === 'unjustified') liveAbsences += 1;
          if (stStat === 'late' || stStat === 'tardy' || stStat === 'tardiness') liveTardiness += 1;
        });

        const mergedDiscipline = {
          absences: liveAbsences > 0 ? liveAbsences : (discRec?.absences ?? 0),
          latecomings: liveTardiness > 0 ? liveTardiness : (discRec?.latecomings || discRec?.tardiness || 0),
          remarks: discRec?.remarks || null,
          punishments: discRec?.punishments || null
        };

        baseStudentMap[sId] = {
          marksMap: scoreMap,
          feesRecord: feeRec || null,
          disciplineRecord: mergedDiscipline,
          adminRemarks: remRec || null,
          studentSubjects: studentSubjects
        };
      });

      setRawProcessedDataMap(baseStudentMap);

      if (typeof window !== 'undefined') {
        const payload = {
          schoolData: fetchedSchoolData,
          studentsList: filteredStudents,
          subjectsList: loadedSubjects,
          rawProcessedDataMap: baseStudentMap
        };

        setIDBCache(cacheKey, payload);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(payload));
        } catch (err) {
          if (err.name === 'QuotaExceededError' || err.code === 22) {
            Object.keys(localStorage).forEach((key) => {
              if (key.startsWith('bg_cache_') || key.startsWith('bc_cache_') || key.startsWith('bi_cache_')) {
                localStorage.removeItem(key);
              }
            });
            try {
              localStorage.setItem(cacheKey, JSON.stringify(payload));
            } catch (retryErr) {
              // IndexedDB already holds full payload safely
            }
          }
        }
      }

    } catch (err) {
      console.error('Error in Bulk Commercial Fetch:', err);
    } finally {
      setIsLoading(false);
    }
  }, [isOpen, effectiveSchoolId, selectedClass, selectedTrade, selectedTerm]);

  useEffect(() => {
    fetchAndCalculateBulkData();
  }, [fetchAndCalculateBulkData]);

  // ==============================================================================
  // DYNAMICALLY COMPUTED PER-STUDENT TOTAL COEFFICIENTS, AVERAGES & TIE-AWARE RANKS
  // ==============================================================================
  const { processedDataMap, classAverage } = useMemo(() => {
    const computedMap = {};
    const studentAverages = [];

    studentsList.forEach((st) => {
      const sId = st.id;
      const base = rawProcessedDataMap[sId];
      if (!base) return;

      const hiddenList = hiddenSubjectsMap[sId] || [];
      const visibleSubjects = (base.studentSubjects || []).filter(
        (sub) => !hiddenList.includes(sub.subject_name.toLowerCase().trim())
      );

      let totalPts = 0;
      let totalCoef = 0;
      let hasMarks = false;

      // Only subjects where a mark was entered (and not highlighted/hidden) count toward this student's totalCoef
      visibleSubjects.forEach((sub) => {
        const subKey = sub.subject_name.toLowerCase().trim();
        const { termScore: scoreVal } = getScoreEntryValues(base.marksMap[subKey]);
        if (!isNaN(scoreVal)) {
          hasMarks = true;
          totalPts += scoreVal * sub.coefficient;
          totalCoef += sub.coefficient;
        }
      });

      const termAvg = hasMarks && totalCoef > 0 ? totalPts / totalCoef : null;
      if (termAvg !== null) {
        studentAverages.push({ studentId: sId, avg: Number(termAvg.toFixed(2)) });
      }

      computedMap[sId] = {
        ...base,
        visibleSubjects,
        hiddenList,
        totalPoints: totalPts,
        totalCoef,
        termAverage: termAvg !== null ? termAvg.toFixed(2) : null,
        termStatus: termAvg !== null ? (termAvg >= 10 ? 'Passed' : 'Failed') : null,
        subjectRanks: {}
      };
    });

    let calculatedAvg = null;
    if (studentAverages.length > 0) {
      const totalAvgSum = studentAverages.reduce((sum, item) => sum + item.avg, 0);
      calculatedAvg = (totalAvgSum / studentAverages.length).toFixed(2);

      // Tie-aware competition ranking (1st, 2nd, 2nd, 4th)
      studentAverages.sort((a, b) => b.avg - a.avg);
      let currentRank = 1;
      studentAverages.forEach((item, index) => {
        if (index > 0 && item.avg < studentAverages[index - 1].avg) {
          currentRank = index + 1;
        }
        if (computedMap[item.studentId]) {
          computedMap[item.studentId].rank = currentRank;
        }
      });
    }

    const allUniqueSubjectKeys = new Set();
    subjectsList.forEach((sub) => allUniqueSubjectKeys.add(sub.subject_name.toLowerCase().trim()));
    studentsList.forEach((st) => {
      (rawProcessedDataMap[st.id]?.studentSubjects || []).forEach((sub) => {
        allUniqueSubjectKeys.add(sub.subject_name.toLowerCase().trim());
      });
    });

    allUniqueSubjectKeys.forEach((subKey) => {
      const subScores = [];

      studentsList.forEach((st) => {
        const hiddenList = hiddenSubjectsMap[st.id] || [];
        if (hiddenList.includes(subKey)) return;

        const { termScore: sVal } = getScoreEntryValues(computedMap[st.id]?.marksMap[subKey]);
        if (!isNaN(sVal)) {
          subScores.push({ studentId: st.id, score: Number(sVal.toFixed(2)) });
        }
      });

      subScores.sort((a, b) => b.score - a.score);
      let currentSubRank = 1;
      subScores.forEach((item, idx) => {
        if (idx > 0 && item.score < subScores[idx - 1].score) {
          currentSubRank = idx + 1;
        }
        if (computedMap[item.studentId]) {
          computedMap[item.studentId].subjectRanks[subKey] = currentSubRank;
        }
      });
    });

    return { processedDataMap: computedMap, classAverage: calculatedAvg };
  }, [studentsList, subjectsList, rawProcessedDataMap, hiddenSubjectsMap]);

  // ==============================================================================
  // DIRECT VECTOR PDF ENGINE WITH BASE64 LOGO LOADING
  // ==============================================================================
  const handleDownloadPDF = async () => {
    const targetStudents =
      viewMode === 'single'
        ? (studentsList[currentIndex] ? [studentsList[currentIndex]] : [])
        : studentsList;

    if (targetStudents.length === 0) return;

    try {
      setIsDownloading(true);
      setStatusMessage('Exporting Vector PDF...');

      const { default: jsPDF } = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const logoUrl = schoolData.logo_url || schoolData.logo || schoolData.school_logo || schoolData.badge_url || schoolData.image_url || schoolInfo?.logo_url || schoolInfo?.logo || null;
      const base64Logo = logoUrl ? await getBase64ImageFromUrl(logoUrl) : null;

      const rawSchoolName = String(schoolData.name || schoolData.institution_name || schoolInfo?.name || '').trim();
      const schoolTitle = rawSchoolName ? rawSchoolName.toUpperCase() : 'COLLEGE NAME';

      const rawRegion = String(schoolData.region || schoolInfo?.region || '').trim();
      const regionText = rawRegion
        ? `REGIONAL DELEGATION FOR SECONDARY EDUCATION FOR THE ${rawRegion.toUpperCase()}`
        : 'REGIONAL DELEGATION FOR SECONDARY EDUCATION';

      const rawDivision = cleanDivisionLabel(schoolData.division || schoolData.subdivision || schoolInfo?.division || '');
      const divisionText = rawDivision
        ? `DIVISIONAL DELEGATION FOR ${rawDivision.toUpperCase()}`
        : '';

      const rawPhone = String(schoolData.contact_line || schoolData.phone || schoolInfo?.phone || '').trim();
      const rawEmail = String(schoolData.official_email || schoolData.email || schoolInfo?.email || '').trim();
      const rawLocation = String(schoolData.address_location || schoolInfo?.address || '').trim();
      const contactParts = [];
      if (rawPhone) contactParts.push(`Phone: ${rawPhone}`);
      if (rawEmail) contactParts.push(`Email: ${rawEmail}`);
      if (rawLocation) contactParts.push(`Location: ${rawLocation}`);
      const contactLineText = contactParts.join('  |  ');

      const rawMotto = String(schoolData.motto || schoolData.school_motto || schoolInfo?.motto || '').trim();
      const mottoBannerText = rawMotto ? `Motto: "${rawMotto}"` : '';

      targetStudents.forEach((student, index) => {
        if (index > 0) pdf.addPage('a4', 'portrait');

        const sId = student.id;
        const stData = processedDataMap[sId] || {};
        const marksMap = stData.marksMap || {};
        const subjectRanks = stData.subjectRanks || {};
        const studentSubs = stData.visibleSubjects || [];
        const isSixthForm = isAdvancedCommercialClass(student.classLevel || student.class_level || selectedClass);

        const sName = student.fullName || student.full_name || student.name || `${student.first_name || ''} ${student.last_name || ''}`.trim();
        const sMatricule = student.unique_code || student.code || student.student_id || student.matricule || '—';
        const sTrade = student.trades_series || student.series || student.trade || student.specialty || selectedTrade;

        const paidAmount = Number(stData.feesRecord?.fees_paid || stData.feesRecord?.amount_paid || 0);
        const balanceAmount = Number(stData.feesRecord?.fee_balance || stData.feesRecord?.balance || 0);
        const displayPaid = paidAmount > 0 ? `${paidAmount.toLocaleString()} FCFA` : '—';
        const displayBalance = paidAmount > 0 ? `${balanceAmount.toLocaleString()} FCFA` : '—';

        // 1. Header Box (Forest Green Theme + Executive Serif Crest Typography + Larger Logo)
        const headerBoxHeight = divisionText ? 31 : 28;
        pdf.setDrawColor(216, 243, 220);
        pdf.setFillColor(244, 249, 244);
        pdf.roundedRect(10, 8, 190, headerBoxHeight, 3, 3, 'FD');

        if (base64Logo) {
          try {
            pdf.addImage(base64Logo, 'PNG', 12.5, 9.5, 24, headerBoxHeight - 3);
          } catch (imgErr) {
            console.warn('Could not render logo in PDF:', imgErr);
          }
        }

        pdf.setFont('times', 'bold');
        pdf.setFontSize(15);
        pdf.setTextColor(27, 67, 50);
        pdf.text(schoolTitle, 114, 14, { align: 'center', charSpace: 0.4 });

        pdf.setFontSize(8.5);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(45, 106, 79);
        pdf.text(`Academic Year: ${currentAcademicYear}`, 114, 18.5, { align: 'center' });

        let nextHeaderY = 22.5;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(27, 67, 50);
        pdf.text(regionText, 114, nextHeaderY, { align: 'center' });
        nextHeaderY += 4;

        if (divisionText) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          pdf.setTextColor(27, 67, 50);
          pdf.text(divisionText, 114, nextHeaderY, { align: 'center' });
          nextHeaderY += 4;
        }

        if (contactLineText) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          pdf.setTextColor(15, 23, 42);
          pdf.text(contactLineText, 114, Math.max(nextHeaderY + 1, divisionText ? 33 : 29.5), { align: 'center' });
        }

        let nextBannerY = 8 + headerBoxHeight + 2;
        if (mottoBannerText) {
          pdf.setDrawColor(183, 228, 199);
          pdf.setFillColor(232, 245, 233);
          pdf.roundedRect(10, nextBannerY, 190, 9.5, 2.5, 2.5, 'FD');
          pdf.setFont('times', 'bolditalic');
          pdf.setFontSize(12.5);
          pdf.setTextColor(27, 67, 50);
          pdf.text(mottoBannerText, 105, nextBannerY + 6.4, { align: 'center', maxWidth: 184 });
          nextBannerY += 11.5;
        }

        // 2. Report Card Title (Large & Prominent)
        const titleY = nextBannerY;
        pdf.setDrawColor(183, 228, 199);
        pdf.setFillColor(216, 243, 220);
        pdf.roundedRect(10, titleY, 190, 9, 2, 2, 'FD');
        pdf.setFont('times', 'bold');
        pdf.setFontSize(11.5);
        pdf.setTextColor(27, 67, 50);
        const termTitle = `TECHNICAL COMMERCIAL (STT) — ${getOrdinalTermWord(currentTermNum).toUpperCase()} REPORT CARD`;
        pdf.text(termTitle, 105, titleY + 6.2, { align: 'center' });

        // 3. Student Details Table
        const studentInfoY = titleY + 11;
        autoTable(pdf, {
          startY: studentInfoY,
          margin: { left: 10, right: 10 },
          body: [
            [
              { content: `Full Name: ${sName}`, styles: { fontStyle: 'bold' } },
              { content: `Class: ${selectedClass}` },
              { content: `Section: Technical Commercial (STT)` },
              { content: `Trade: ${sTrade}` }
            ],
            [
              { content: `Matricule: ${sMatricule}`, styles: { textColor: [27, 67, 50], fontStyle: 'bold' } },
              { content: `Enrolment: ${studentsList.length} Students` },
              { content: `Fees Paid: ${displayPaid}`, styles: { textColor: [4, 120, 87], fontStyle: 'bold' } },
              { content: `Fee Balance: ${displayBalance}`, styles: { textColor: [220, 38, 38], fontStyle: 'bold' } }
            ]
          ],
          theme: 'plain',
          styles: { fontSize: 8, cellPadding: 2 },
          tableLineColor: [216, 243, 220],
          tableLineWidth: 0.2
        });

        // 4. Marks Table (With Seq 1/2, Term Score, Total Marks, Grade & Rank)
        const tableData = studentSubs.map((sub) => {
          const subKey = sub.subject_name.toLowerCase().trim();
          const { seq1, seq2, termScore: score } = getScoreEntryValues(marksMap[subKey]);
          const coef = Number(sub.coefficient || 1);

          const isSeq1Valid = !isNaN(seq1);
          const isSeq2Valid = !isNaN(seq2);
          const isScoreValid = !isNaN(score);
          const totalScoreVal = isScoreValid ? (score * coef).toFixed(1) : '—';
          const maxPossible = coef * 20;

          const calculatedGrade = isScoreValid ? calculateGrade(score, isSixthForm) : '—';
          const rawRank = subjectRanks[subKey];

          return [
            sub.subject_name,
            coef,
            isSeq1Valid ? seq1 : '—',
            isSeq2Valid ? seq2 : '—',
            isScoreValid ? score : '—',
            isScoreValid ? `${totalScoreVal} / ${maxPossible}` : '—',
            calculatedGrade,
            rawRank ? getOrdinalSuffix(rawRank) : '—',
            sub.resolved_instructor || '—'
          ];
        });

        autoTable(pdf, {
          startY: pdf.lastAutoTable.finalY + 2,
          margin: { left: 10, right: 10 },
          head: [['Subject Name', 'Coef', seqFirstLabel, seqSecondLabel, 'Term Score', 'Total Marks', 'Grade', 'Rank', 'Instructor']],
          body: tableData,
          theme: 'grid',
          headStyles: { fillColor: [27, 67, 50], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold', halign: 'center' },
          bodyStyles: { fontSize: 7.5, cellPadding: 1.4 },
          columnStyles: {
            0: { fontStyle: 'bold', halign: 'left' },
            1: { halign: 'center', fontStyle: 'bold' },
            2: { halign: 'center', fontStyle: 'bold' },
            3: { halign: 'center', fontStyle: 'bold' },
            4: { halign: 'center', fontStyle: 'bold' },
            5: { halign: 'center', fontStyle: 'bold' },
            6: { halign: 'center', fontStyle: 'bold' },
            7: { halign: 'center', fontStyle: 'bold' },
            8: { halign: 'left' }
          },
          didParseCell: (data) => {
            if (data.section === 'body') {
              if ([2, 3, 4].includes(data.column.index)) {
                const rawScore = data.cell.raw;
                if (typeof rawScore === 'number') {
                  data.cell.styles.textColor = rawScore >= 10 ? [29, 78, 216] : [220, 38, 38];
                }
              } else if (data.column.index === 5) {
                const rawTermScore = data.row.cells[4].raw;
                if (typeof rawTermScore === 'number') {
                  data.cell.styles.textColor = rawTermScore >= 10 ? [29, 78, 216] : [220, 38, 38];
                }
              } else if (data.column.index === 6) {
                const gradeVal = data.cell.raw;
                const passGrade = isPassingGrade(gradeVal, isSixthForm);
                if (passGrade === true) {
                  data.cell.styles.textColor = [29, 78, 216];
                } else if (passGrade === false) {
                  data.cell.styles.textColor = [220, 38, 38];
                }
              } else if (data.column.index === 7) {
                const rawTermScore = data.row.cells[4].raw;
                if (typeof rawTermScore === 'number') {
                  const rankPass = isPassingRankScore(rawTermScore, isSixthForm);
                  data.cell.styles.textColor = rankPass ? [29, 78, 216] : [220, 38, 38];
                }
              }
            }
          }
        });

        // 5. Summary Bar
        const summaryY = pdf.lastAutoTable.finalY + 3;
        pdf.setFillColor(27, 67, 50);
        pdf.roundedRect(10, summaryY, 190, 9, 2, 2, 'F');

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(183, 228, 199);

        pdf.text('TOTAL POINTS', 25, summaryY + 2.8, { align: 'center' });
        pdf.text('TERM AVERAGE', 63, summaryY + 2.8, { align: 'center' });
        pdf.text('STUDENT RANK', 101, summaryY + 2.8, { align: 'center' });
        pdf.text('CLASS AVG', 139, summaryY + 2.8, { align: 'center' });
        pdf.text('STATUS', 177, summaryY + 2.8, { align: 'center' });

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(255, 255, 255);

        pdf.text(stData.totalCoef > 0 ? `${stData.totalPoints?.toFixed(1)} / ${stData.totalCoef * 20}` : '—', 25, summaryY + 7.2, { align: 'center' });

        pdf.setTextColor(252, 211, 77);
        pdf.text(stData.termAverage ? `${stData.termAverage} / 20` : '—', 63, summaryY + 7.2, { align: 'center' });

        const overallRankPass = stData.termAverage !== null ? isPassingRankScore(Number(stData.termAverage), isSixthForm) : null;
        if (stData.rank && overallRankPass === true) {
          pdf.setTextColor(147, 197, 253);
        } else if (stData.rank && overallRankPass === false) {
          pdf.setTextColor(248, 113, 113);
        } else {
          pdf.setTextColor(255, 255, 255);
        }
        pdf.text(stData.rank ? getOrdinalSuffix(stData.rank) : '—', 101, summaryY + 7.2, { align: 'center' });

        pdf.setTextColor(255, 255, 255);
        pdf.text(classAverage ? `${classAverage} / 20` : '—', 139, summaryY + 7.2, { align: 'center' });

        if (stData.termStatus === 'Passed') pdf.setTextColor(52, 211, 153);
        else if (stData.termStatus === 'Failed') pdf.setTextColor(248, 113, 113);
        else pdf.setTextColor(226, 232, 240);

        pdf.text(stData.termStatus || '—', 177, summaryY + 7.2, { align: 'center' });

        // 6. Expanded Discipline & Remarks Section (PDF)
        const discY = summaryY + 11;
        autoTable(pdf, {
          startY: discY,
          margin: { left: 10, right: 10 },
          body: [
            [
              {
                content: `DISCIPLINE & CONDUCT\nUnjustified Absences: ${stData.disciplineRecord?.absences ?? 0} times\nTardiness: ${stData.disciplineRecord?.latecomings || stData.disciplineRecord?.tardiness || 0} times\nRemark: ${stData.disciplineRecord?.remarks ? `"${stData.disciplineRecord.remarks}"` : ''}\n `,
                styles: { cellWidth: 93 }
              },
              {
                content: `PRINCIPAL REMARKS\n${stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text ? `"${stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text}"` : ''}\n\n `,
                styles: { cellWidth: 93 }
              }
            ]
          ],
          theme: 'grid',
          styles: { fontSize: 8, cellPadding: 2.5 },
          tableLineColor: [216, 243, 220],
          tableLineWidth: 0.2
        });

        // 7. Signatures Block
        const sigY = pdf.lastAutoTable.finalY + 10;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(27, 67, 50);

        pdf.text('HEAD OF COMMERCIAL DEPARTMENT', 50, sigY, { align: 'center' });
        pdf.text('THE PRINCIPAL', 160, sigY, { align: 'center' });

        pdf.setLineDashPattern([1, 1], 0);
        pdf.line(25, sigY + 8, 75, sigY + 8);
        pdf.line(135, sigY + 8, 185, sigY + 8);

        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(7);
        pdf.setTextColor(148, 163, 184);
        pdf.text('Signature & Stamp', 50, sigY + 12, { align: 'center' });
        pdf.text('Signature & Stamp', 160, sigY + 12, { align: 'center' });
      });

      const filePrefix =
        viewMode === 'single' && targetStudents[0]
          ? (targetStudents[0].fullName || targetStudents[0].full_name || targetStudents[0].name || 'Student').replace(/[^a-zA-Z0-9]/g, '_')
          : selectedClass.replace(/[^a-zA-Z0-9]/g, '_');

      pdf.save(`${filePrefix}_${selectedTerm}_Commercial_ReportCard${viewMode === 'single' ? '' : 's'}.pdf`);
    } catch (err) {
      console.error('Error generating vector PDF:', err);
      alert('Failed to generate PDF file directly.');
    } finally {
      setIsDownloading(false);
      setStatusMessage('');
    }
  };

  if (!isOpen) return null;

  const currentStudent = studentsList[currentIndex] || {};
  const mottoValue = schoolData.motto || schoolData.school_motto || schoolInfo?.motto || '';

  const renderSingleCard = (student, index) => {
    const sId = student.id;
    const stData = processedDataMap[sId] || {};
    const marksMap = stData.marksMap || {};
    const subjectRanks = stData.subjectRanks || {};
    const allStudentSubs = stData.studentSubjects || subjectsList;
    const hiddenList = stData.hiddenList || [];
    const isSixthForm = isAdvancedCommercialClass(student.classLevel || student.class_level || selectedClass);

    const sName = student.fullName || student.full_name || student.name || `${student.first_name || ''} ${student.last_name || ''}`.trim();
    const sMatricule = student.unique_code || student.code || student.student_id || student.matricule || '—';
    const sTrade = student.trades_series || student.series || student.trade || student.specialty || selectedTrade;

    const paidAmount = Number(stData.feesRecord?.fees_paid || stData.feesRecord?.amount_paid || 0);
    const balanceAmount = Number(stData.feesRecord?.fee_balance || stData.feesRecord?.balance || 0);
    const displayPaid = paidAmount > 0 ? `${paidAmount.toLocaleString()} FCFA` : '—';
    const displayBalance = paidAmount > 0 ? `${balanceAmount.toLocaleString()} FCFA` : '—';

    // FORCED LOGO & PHOTO RESOLUTION
    const logoSrc = schoolData.logo_url || schoolData.logo || schoolData.school_logo || schoolData.badge_url || schoolData.image_url || schoolInfo?.logo_url || schoolInfo?.logo || null;
    const photoSrc = student.picture || student.photo_url || student.passport_photo || student.image || null;

    const configuredDivision = cleanDivisionLabel(schoolData.division || schoolData.subdivision || schoolInfo?.division || '');
    const overallRankIsPass = stData.termAverage !== null ? isPassingRankScore(Number(stData.termAverage), isSixthForm) : null;

    return (
      <div
        key={sId || index}
        className="bulk-student-a4-page bg-[#fdfbf7] text-[#2d3748] p-3 sm:p-5 rounded-2xl shadow-xl border border-[#d8f3dc] max-w-4xl w-full mx-auto space-y-2.5 text-xs print:p-0 print:border-none print:shadow-none print:rounded-none print:space-y-2.5 print:max-w-full print:bg-white mb-6"
      >
        {/* HEADER BRANDING WITH LARGER CHARMING LOGO & INTERNATIONAL EDITORIAL HEADING */}
        <div className="border border-[#d8f3dc] bg-[#f4f9f4] rounded-xl p-2.5 sm:p-3 flex flex-col sm:flex-row items-center gap-3.5">
          <div className="w-24 h-24 sm:w-28 sm:h-28 border-2 border-[#1b4332]/30 rounded-2xl bg-white flex items-center justify-center shrink-0 overflow-hidden p-1.5 shadow-md ring-4 ring-[#d8f3dc]/60">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="School Logo"
                className="w-full h-full object-contain rounded-xl"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'flex';
                }}
              />
            ) : null}
            <div className={`flex-col items-center justify-center text-[#1b4332] p-1 text-center ${logoSrc ? 'hidden' : 'flex'}`}>
              <svg className="w-9 h-9 text-[#1b4332] mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 14l9-5-9-5-9 5 9 5z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0112 20.055a11.952 11.952 0 01-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
              </svg>
              <span className="text-[8px] font-black uppercase tracking-tighter">SCHOOL LOGO</span>
            </div>
          </div>

          <div className="flex-1 w-full border border-[#d8f3dc] rounded-lg bg-white divide-y divide-[#d8f3dc] text-center">
            <div className="p-1.5">
              <h1 className="text-lg sm:text-2xl font-serif font-black text-[#1b4332] uppercase tracking-wider break-words">
                {schoolData.name || schoolData.institution_name || schoolInfo?.name || 'COLLEGE NAME'}
              </h1>
              <p className="text-[10px] sm:text-xs font-semibold text-[#2d6a4f] mt-0.5">
                Academic Year: {currentAcademicYear}
              </p>
            </div>

            <div className="p-0.5 bg-[#f4f9f4]">
              <p className="text-[9px] sm:text-xs font-black text-[#1b4332] uppercase tracking-tight">
                REGIONAL DELEGATION FOR SECONDARY EDUCATION
                {schoolData.region && ` FOR THE ${schoolData.region.toUpperCase()}`}
              </p>
              {configuredDivision && (
                <p className="text-[9px] sm:text-xs font-black text-[#1b4332] uppercase tracking-tight">
                  DIVISIONAL DELEGATION FOR {configuredDivision.toUpperCase()}
                </p>
              )}
            </div>

            {/* INTERNATIONAL STANDARD TEXT SIZE FOR ADDRESS */}
            <div className="p-1 flex justify-center items-center gap-x-2 sm:gap-x-4 text-[10px] sm:text-sm font-bold text-[#1b4332] flex-wrap">
              <span>Phone: {schoolData.contact_line || schoolData.phone || schoolInfo?.phone || '—'}</span>
              <span>Email: {schoolData.official_email || schoolData.email || schoolInfo?.email || '—'}</span>
              {(schoolData.address_location || schoolInfo?.address) && (
                <span>Location: {schoolData.address_location || schoolInfo?.address}</span>
              )}
            </div>
          </div>
        </div>

        {/* MOTTO LINE (LARGE FULL-WIDTH BANNER) */}
        {mottoValue && (
          <div className="w-full py-2.5 px-4 bg-[#e8f5e9] border border-[#d8f3dc] rounded-xl text-center shadow-sm">
            <p className="text-base sm:text-xl font-serif italic font-extrabold text-[#1b4332] tracking-wide">
              Motto: "{mottoValue}"
            </p>
          </div>
        )}

        {/* TERM REPORT HEADER (LARGE & PROMINENT) */}
        <div className="p-2 bg-[#d8f3dc]/70 border border-[#b7e4c7] rounded-xl text-center shadow-sm">
          <h2 className="text-sm sm:text-lg font-serif font-extrabold text-[#1b4332] uppercase tracking-wider">
            TECHNICAL COMMERCIAL (STT) — {getOrdinalTermWord(currentTermNum).toUpperCase()} REPORT CARD
          </h2>
        </div>

        {/* STUDENT PROFILE & FINANCIAL OVERVIEW WITH FORCED PHOTO CONTAINER */}
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 items-center bg-[#f4f9f4] p-2.5 rounded-xl border border-[#d8f3dc] text-[11px]">
          <div className="w-16 h-16 rounded-xl bg-white border border-[#d8f3dc] flex items-center justify-center shrink-0 overflow-hidden shadow-inner">
            {photoSrc ? (
              <img
                src={photoSrc}
                alt={sName}
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  if (e.currentTarget.nextSibling) e.currentTarget.nextSibling.style.display = 'flex';
                }}
              />
            ) : null}
            <div className={`flex-col items-center justify-center text-slate-400 ${photoSrc ? 'hidden' : 'flex'}`}>
              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
              <span className="text-[7px] font-medium uppercase">No Photo</span>
            </div>
          </div>

          <div className="flex-1 w-full grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Full Name</span>
              <strong className="text-slate-900 block truncate">{sName}</strong>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Class</span>
              <strong className="text-slate-900 block">{selectedClass}</strong>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Section</span>
              <strong className="text-[#1b4332] block truncate">Technical Commercial (STT)</strong>
            </div>
            <div>
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Trade / Specialty</span>
              <strong className="text-slate-900 block truncate">{sTrade}</strong>
            </div>

            <div className="border-t border-[#d8f3dc] pt-1">
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Matricule (Unique ID)</span>
              <strong className="text-[#1b4332] font-mono block">{sMatricule}</strong>
            </div>
            <div className="border-t border-[#d8f3dc] pt-1">
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Class Enrolment</span>
              <strong className="text-slate-900 block">{studentsList.length} Students</strong>
            </div>
            <div className="border-t border-[#d8f3dc] pt-1 text-left sm:text-right">
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Fees Paid</span>
              <strong className="text-emerald-700 block">{displayPaid}</strong>
            </div>
            <div className="border-t border-[#d8f3dc] pt-1 text-left sm:text-right">
              <span className="text-slate-400 block text-[9px] uppercase font-bold">Fee Balance</span>
              <strong className="text-red-600 font-bold block">{displayBalance}</strong>
            </div>
          </div>
        </div>

        {/* DYNAMIC MARKS TABLE WITH SEQ 1/2, TERM SCORE, GRADE & RANK */}
        <div className="overflow-x-auto -mx-1 sm:mx-0">
          <table className="w-full text-left text-[10px] border border-[#d8f3dc] rounded-lg overflow-hidden min-w-[640px] sm:min-w-full">
            <thead className="bg-[#1b4332] text-white uppercase text-[8px] tracking-wider">
              <tr>
                <th className="p-1">Subject Name</th>
                <th className="p-1 text-center">Coef</th>
                <th className="p-1 text-center">{seqFirstLabel}</th>
                <th className="p-1 text-center">{seqSecondLabel}</th>
                <th className="p-1 text-center">Term Score</th>
                <th className="p-1 text-center">Total Marks</th>
                <th className="p-1 text-center">Grade</th>
                <th className="p-1 text-center">Rank</th>
                <th className="p-1">Instructor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8f3dc] bg-white text-[10px]">
              {allStudentSubs.length === 0 ? (
                <tr>
                  <td colSpan="9" className="p-3 text-center text-red-600 font-bold bg-red-50 italic">
                    No configured subjects found for this class in class_coefficients table.
                  </td>
                </tr>
              ) : (
                allStudentSubs.map((sub, idx) => {
                  const subKey = sub.subject_name.toLowerCase().trim();
                  const isHighlightedHidden = hiddenList.includes(subKey);
                  const { seq1, seq2, termScore: score } = getScoreEntryValues(marksMap[subKey]);
                  const coef = Number(sub.coefficient || 1);

                  const isSeq1Valid = !isNaN(seq1);
                  const isSeq2Valid = !isNaN(seq2);
                  const isScoreValid = !isNaN(score);
                  const totalScoreVal = isScoreValid ? (score * coef).toFixed(1) : null;
                  const maxPossible = coef * 20;

                  const seq1TextColor = isSeq1Valid ? (seq1 >= 10 ? 'text-blue-700 font-bold' : 'text-red-600 font-bold') : 'text-slate-400';
                  const seq2TextColor = isSeq2Valid ? (seq2 >= 10 ? 'text-blue-700 font-bold' : 'text-red-600 font-bold') : 'text-slate-400';
                  const isPass = isScoreValid && score >= 10;
                  const scoreTextColor = isScoreValid ? (isPass ? 'text-blue-700 font-bold' : 'text-red-600 font-bold') : 'text-slate-400';

                  const calculatedGrade = isScoreValid ? calculateGrade(score, isSixthForm) : '—';
                  const gradePass = isPassingGrade(calculatedGrade, isSixthForm);
                  const gradeTextColor =
                    gradePass === true
                      ? 'text-blue-700 font-black'
                      : gradePass === false
                      ? 'text-red-600 font-black'
                      : 'text-slate-800 font-black';

                  const rawRank = subjectRanks[subKey];
                  const rankPass = isScoreValid ? isPassingRankScore(score, isSixthForm) : null;
                  const rankTextColor =
                    rankPass === true
                      ? 'text-blue-700 font-bold'
                      : rankPass === false
                      ? 'text-red-600 font-bold'
                      : 'text-[#2d6a4f] font-bold';

                  return (
                    <tr
                      key={sub.id || `comm_row_${sId}_${idx}_${sub.subject_name}`}
                      onClick={() => toggleHighlightSubject(sId, sub.subject_name)}
                      title={
                        isHighlightedHidden
                          ? 'Highlighted (will NOT print) — Click to unhighlight'
                          : 'Click to highlight & exclude from print'
                      }
                      className={
                        isHighlightedHidden
                          ? 'no-print bg-amber-200/90 text-amber-950 line-through decoration-red-600 cursor-pointer transition-colors'
                          : 'hover:bg-[#f4f9f4] cursor-pointer transition-colors'
                      }
                    >
                      <td className="p-1 font-bold text-slate-900">
                        <span>{sub.subject_name}</span>
                        {isHighlightedHidden && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[8px] font-black uppercase no-underline inline-block">
                            Hidden from Print
                          </span>
                        )}
                      </td>
                      <td className="p-1 text-center font-bold text-[#1b4332]">{coef}</td>
                      <td className={`p-1 text-center ${seq1TextColor}`}>{isSeq1Valid ? seq1 : '—'}</td>
                      <td className={`p-1 text-center ${seq2TextColor}`}>{isSeq2Valid ? seq2 : '—'}</td>
                      <td className={`p-1 text-center ${scoreTextColor}`}>{isScoreValid ? score : '—'}</td>
                      <td className={`p-1 text-center font-black ${scoreTextColor}`}>
                        {totalScoreVal !== null ? `${totalScoreVal} / ${maxPossible}` : '—'}
                      </td>
                      <td className={`p-1 text-center ${gradeTextColor}`}>{calculatedGrade}</td>
                      <td className={`p-1 text-center ${rankTextColor}`}>{rawRank ? getOrdinalSuffix(rawRank) : '—'}</td>
                      <td className="p-1 text-slate-600 truncate max-w-[110px]">{sub.resolved_instructor || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* PERFORMANCE SUMMARY BAR */}
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 bg-[#1b4332] text-white p-2.5 rounded-xl text-center">
          <div>
            <span className="text-[8px] sm:text-[9px] text-[#b7e4c7] uppercase block font-semibold">Total Points</span>
            <strong className="text-xs sm:text-sm">{stData.totalCoef > 0 ? `${stData.totalPoints?.toFixed(1)} / ${stData.totalCoef * 20}` : '—'}</strong>
          </div>
          <div>
            <span className="text-[8px] sm:text-[9px] text-[#b7e4c7] uppercase block font-semibold">Term Average</span>
            <strong className="text-xs sm:text-base font-black text-amber-300">{stData.termAverage ? `${stData.termAverage} / 20` : '—'}</strong>
          </div>
          <div>
            <span className="text-[8px] sm:text-[9px] text-[#b7e4c7] uppercase block font-semibold">Student Rank</span>
            <strong
              className={`text-xs sm:text-sm font-extrabold ${
                stData.rank && overallRankIsPass === true
                  ? 'text-sky-300'
                  : stData.rank && overallRankIsPass === false
                  ? 'text-red-400'
                  : 'text-white'
              }`}
            >
              {stData.rank ? getOrdinalSuffix(stData.rank) : '—'}
            </strong>
          </div>
          <div>
            <span className="text-[8px] sm:text-[9px] text-[#b7e4c7] uppercase block font-semibold">Class Avg</span>
            <strong className="text-xs sm:text-sm">{classAverage ? `${classAverage} / 20` : '—'}</strong>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <span className="text-[8px] sm:text-[9px] text-[#b7e4c7] uppercase block font-semibold">Status</span>
            <strong className={`text-xs sm:text-sm font-bold ${stData.termStatus === 'Passed' ? 'text-emerald-300' : stData.termStatus === 'Failed' ? 'text-red-300' : 'text-slate-300'}`}>
              {stData.termStatus || '—'}
            </strong>
          </div>
        </div>

        {/* EXPANDED DISCIPLINE & PRINCIPAL REMARKS GRID */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
          <div className="p-3 bg-[#f4f9f4] border border-[#d8f3dc] rounded-xl space-y-1 min-h-[65px]">
            <span className="font-extrabold text-[#1b4332] uppercase block text-[10px]">Discipline & Conduct</span>
            <p className="text-slate-600">Unjustified Absences: <strong className="text-slate-900">{stData.disciplineRecord?.absences ?? 0} times</strong></p>
            <p className="text-slate-600">Tardiness: <strong className="text-slate-900">{stData.disciplineRecord?.latecomings || stData.disciplineRecord?.tardiness || 0} times</strong></p>
            <p className="text-slate-700 italic text-[10px] truncate">{stData.disciplineRecord?.remarks ? `"${stData.disciplineRecord.remarks}"` : ''}</p>
          </div>
          <div className="p-3 bg-[#f4f9f4] border border-[#d8f3dc] rounded-xl space-y-1 min-h-[65px]">
            <span className="font-extrabold text-[#1b4332] uppercase block text-[10px]">Principal Remarks</span>
            <p className="text-slate-700 italic text-[11px] min-h-[35px]">
              {stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text ? `"${stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text}"` : ''}
            </p>
          </div>
        </div>

        {/* SIGNATURES & ENDORSEMENT SECTION */}
        <div className="pt-3 border-t border-[#d8f3dc] grid grid-cols-2 gap-4 sm:gap-8 text-[11px] text-center">
          <div className="space-y-5">
            <p className="font-bold text-[#1b4332] uppercase text-[10px]">Head of Commercial Department</p>
            <div className="border-b border-dashed border-[#2d6a4f] mx-2 sm:mx-6"></div>
            <p className="text-[9px] text-slate-400 italic">Signature & Stamp</p>
          </div>
          <div className="space-y-5">
            <p className="font-bold text-[#1b4332] uppercase text-[10px]">The Principal</p>
            <div className="border-b border-dashed border-[#2d6a4f] mx-2 sm:mx-6"></div>
            <p className="text-[9px] text-slate-400 italic">Signature & Stamp</p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-start overflow-y-auto p-2 sm:p-4 print:p-0 print:bg-white print:fixed print:inset-0 print:z-[9999]">

      {/* TOOLBAR CONTROLS */}
      <div className="no-print w-full max-w-5xl bg-[#1b4332] border border-[#2d6a4f] rounded-2xl p-3 sm:p-4 mb-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4 text-white sticky top-2 z-10 shadow-2xl">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-amber-300 flex items-center gap-2">
            📄 Technical Commercial (STT) — <span className="text-white">{selectedClass}</span>
          </h2>
          <p className="text-xs text-[#b7e4c7] mt-0.5">
            Specialty Enrolment: <span className="text-white font-bold">{studentsList.length} Students</span> | Trade: <span className="text-amber-300 font-bold">{selectedTrade}</span> | Term: <span className="text-white font-medium">{selectedTerm}</span>
          </p>
          <p className="text-[11px] text-amber-200/90 mt-1">
            <strong>Note:</strong> Total points and averages reflect only the subjects a student offers. To exclude an unoffered subject from printing, click its row to highlight it; click again to unhighlight.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">

          {/* TECHNICAL COMMERCIAL TRACK LOCKED */}
          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-[#b7e4c7] font-medium">Education Track</label>
            <select
              value={selectedTrack}
              onChange={(e) => handleTrackSelect(e.target.value)}
              className="bg-[#2d6a4f] border border-[#d8f3dc]/30 rounded-lg px-2.5 py-1.5 text-white font-medium focus:border-amber-300 focus:outline-none max-w-[140px] sm:max-w-[170px] truncate"
            >
              <option value="commercial">Technical Commercial (STT)</option>
            </select>
          </div>

          {/* CLASS SELECTOR */}
          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-[#b7e4c7] font-medium">Class Level</label>
            <select
              value={selectedClass}
              onChange={(e) => { setSelectedClass(e.target.value); setCurrentIndex(0); }}
              className="bg-[#2d6a4f] border border-[#d8f3dc]/30 rounded-lg px-2.5 py-1.5 text-white font-medium focus:border-amber-300 focus:outline-none max-w-[140px] sm:max-w-[170px] truncate"
            >
              {(TECHNICAL_COMMERCIAL_CATALOG || []).map((cls) => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </select>
          </div>

          {/* TRADE SELECTOR */}
          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-[#b7e4c7] font-medium">Trade / Specialty</label>
            <select
              value={selectedTrade}
              onChange={(e) => { setSelectedTrade(e.target.value); setCurrentIndex(0); }}
              className="bg-[#2d6a4f] border border-[#d8f3dc]/30 rounded-lg px-2.5 py-1.5 text-white font-medium focus:border-amber-300 focus:outline-none max-w-[130px] sm:max-w-[160px] truncate"
            >
              {availableTrades.map((tr) => (
                <option key={tr} value={tr}>{tr === 'ALL' ? 'All Commercial Specialties' : tr}</option>
              ))}
            </select>
          </div>

          {/* TERM SELECTOR */}
          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-[#b7e4c7] font-medium">Evaluation Term</label>
            <select
              value={selectedTerm}
              onChange={(e) => { setSelectedTerm(e.target.value); setCurrentIndex(0); }}
              className="bg-[#2d6a4f] border border-[#d8f3dc]/30 rounded-lg px-2.5 py-1.5 text-white font-medium focus:border-amber-300 focus:outline-none"
            >
              <option value="Term 1">Term 1</option>
              <option value="Term 2">Term 2</option>
              <option value="Term 3">Term 3</option>
            </select>
          </div>

          {/* VIEW TOGGLE */}
          <div className="flex items-center bg-[#2d6a4f] rounded-xl p-1 border border-[#d8f3dc]/30 self-end">
            <button
              type="button"
              onClick={() => setViewMode('single')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                viewMode === 'single' ? 'bg-amber-400 text-slate-950 font-bold' : 'text-[#b7e4c7] hover:text-white'
              }`}
            >
              Single Card
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                viewMode === 'all' ? 'bg-amber-400 text-slate-950 font-bold' : 'text-[#b7e4c7] hover:text-white'
              }`}
            >
              Full Trade ({studentsList.length})
            </button>
          </div>

          {/* PAGINATION */}
          {viewMode === 'single' && studentsList.length > 0 && (
            <div className="flex items-center gap-1.5 self-end">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => prev - 1)}
                className="px-2.5 py-1.5 bg-[#2d6a4f] border border-[#d8f3dc]/30 rounded-lg text-xs hover:bg-emerald-700 disabled:opacity-40"
              >
                ◀ Previous
              </button>
              <span className="text-xs font-mono px-1">
                {currentIndex + 1}/{studentsList.length}
              </span>
              <button
                type="button"
                disabled={currentIndex >= studentsList.length - 1}
                onClick={() => setCurrentIndex((prev) => prev + 1)}
                className="px-2.5 py-1.5 bg-[#2d6a4f] border border-[#d8f3dc]/30 rounded-lg text-xs hover:bg-emerald-700 disabled:opacity-40"
              >
                Next ▶
              </button>
            </div>
          )}

          {/* PRINT & DOWNLOAD PDF BUTTONS */}
          <div className="flex items-center gap-2 self-end">
            <button
              type="button"
              disabled={isDownloading || studentsList.length === 0}
              onClick={handleDownloadPDF}
              className="px-2 sm:px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow transition-all flex items-center gap-1 shrink-0 disabled:opacity-50"
              title={viewMode === 'single' ? 'Download Current Student PDF' : 'Download Vector PDF'}
            >
              <span className="text-sm">📥</span>
              <span className="hidden sm:inline">
                {isDownloading
                  ? statusMessage || 'Exporting...'
                  : viewMode === 'single'
                  ? 'Download Current PDF'
                  : 'Download Vector PDF'}
              </span>
              <span className="inline sm:hidden">
                {isDownloading ? '...' : 'PDF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-2 sm:px-4 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black rounded-xl shadow-md transition-all shrink-0"
            >
              Print
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-2 sm:px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white text-xs font-bold rounded-xl transition-all shrink-0"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden !important;
          }

          .no-print {
            display: none !important;
          }

          #bulk-commercial-pdf-container,
          #bulk-commercial-pdf-container * {
            visibility: visible !important;
          }

          #bulk-commercial-pdf-container {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            display: block !important;
          }

          body {
            background: #ffffff !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .bulk-student-a4-page {
            page-break-before: always !important;
            page-break-after: always !important;
            break-before: page !important;
            break-after: page !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;

            width: 210mm !important;
            height: 290mm !important;
            max-height: 290mm !important;

            margin: 0 auto !important;
            padding: 4mm 6mm !important;
            box-sizing: border-box !important;
            overflow: hidden !important;

            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .bulk-student-a4-page:first-child {
            page-break-before: auto !important;
            break-before: auto !important;
          }

          @page {
            size: A4 portrait;
            margin: 0;
          }
        }
      `}</style>

      {/* PREVIEW CONTAINER */}
      <div id="bulk-commercial-pdf-container" className="w-full flex flex-col items-center gap-8 pb-12 print:gap-0 print:pb-0">
        {isLoading ? (
          <div className="no-print bg-[#1b4332] border border-[#2d6a4f] text-[#b7e4c7] p-8 rounded-2xl text-center max-w-md my-auto shadow-2xl">
            <p className="font-semibold text-base mb-1 animate-pulse text-amber-300">Loading Technical Commercial Trade...</p>
            <p className="text-xs text-[#b7e4c7]">Calculating averages and positions for {selectedClass} ({selectedTrade}).</p>
          </div>
        ) : studentsList.length === 0 ? (
          <div className="no-print bg-[#1b4332] border border-[#2d6a4f] text-[#b7e4c7] p-8 rounded-2xl text-center max-w-md my-auto shadow-2xl">
            <p className="font-semibold text-base mb-1 text-white">No Enrolled Students</p>
            <p className="text-xs text-[#b7e4c7]">
              No commercial students found matching <span className="text-amber-300 font-semibold">{selectedClass}</span> in specialty <span className="text-white font-semibold">{selectedTrade}</span>.
            </p>
          </div>
        ) : viewMode === 'single' ? (
          renderSingleCard(currentStudent, currentIndex)
        ) : (
          studentsList.map((student, idx) => renderSingleCard(student, idx))
        )}
      </div>
    </div>
  );
}