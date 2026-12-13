'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../../lib/supabase';
import { getCurrentAcademicYear } from '../../../lib/academicYear';
import { GENERAL_LOWER_CLASSES, GENERAL_CLASSES_CATALOG, GENERAL_SERIES_CATALOG } from '../../admin-dashboard/page';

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

// 9/20 and above = blue rank for Ordinary Level; 8/20 (40% Grade E) and above = blue rank for Advanced Level
function isPassingRankScore(score, isSixthForm) {
  if (score === undefined || score === null || isNaN(Number(score))) return null;
  const val = Number(score);
  return isSixthForm ? val >= 8 : val >= 9;
}

function normalizeClass(cls) {
  if (!cls) return '';
  return cls.toLowerCase().replace(/\(.*?\)/g, '').trim();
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

// Image to Base64 converter for CORS-safe Vector PDF Logo Support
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
const openGeneralReportsDB = () => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      resolve(null);
      return;
    }
    const request = window.indexedDB.open('ClassLogsBulkGeneralDB', 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('general_reports')) {
        db.createObjectStore('general_reports');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
};

const getIDBCache = async (key) => {
  try {
    const db = await openGeneralReportsDB();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction('general_reports', 'readonly');
      const store = tx.objectStore('general_reports');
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
    const db = await openGeneralReportsDB();
    if (!db) return;
    const tx = db.transaction('general_reports', 'readwrite');
    const store = tx.objectStore('general_reports');
    store.put(val, key);
  } catch (e) {
    // Silent catch
  }
};
export default function BulkGeneralReportCard({
  isOpen,
  onClose,
  activeClass = '',
  activeTerm = 'Term 1',
  schoolInfo = {}
}) {

  const [selectedClass, setSelectedClass] = useState(activeClass || '');
  const [selectedTerm, setSelectedTerm] = useState(activeTerm || 'Term 1');
  const [selectedSeries, setSelectedSeries] = useState('ALL');
  const [viewMode, setViewMode] = useState('all');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [hasRestoredSelection, setHasRestoredSelection] = useState(false);

  // Per-school, per-student highlighted (excluded from print) subjects state
  const [hiddenSubjectsMap, setHiddenSubjectsMap] = useState({});
  const [studentsList, setStudentsList] = useState([]);
  const [subjectsList, setSubjectsList] = useState([]);
  const [rawProcessedDataMap, setRawProcessedDataMap] = useState({});
  const [schoolData, setSchoolData] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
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
const lastSelectionKey = useMemo(() => {
    const id = effectiveSchoolId || 'default';
    return `last_bulk_gen_selection_${id}`;
  }, [effectiveSchoolId]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    let restored = false;
    try {
      const saved = localStorage.getItem(lastSelectionKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.selectedClass) {
          setSelectedClass(parsed.selectedClass);
          restored = true;
        }
        if (parsed.selectedTerm) setSelectedTerm(parsed.selectedTerm);
        if (parsed.selectedSeries) setSelectedSeries(parsed.selectedSeries);
        if (parsed.viewMode) setViewMode(parsed.viewMode);
        if (typeof parsed.currentIndex === 'number') setCurrentIndex(parsed.currentIndex);
      }
    } catch (e) {
      // Safe fallback
    }

    if (!restored) {
      if (activeClass) setSelectedClass(activeClass);
      if (activeTerm) setSelectedTerm(activeTerm);
      setSelectedSeries('ALL');
      setCurrentIndex(0);
    }
    setHasRestoredSelection(true);
  }, [isOpen, lastSelectionKey]);

  useEffect(() => {
    if (!hasRestoredSelection || typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        lastSelectionKey,
        JSON.stringify({
          selectedClass,
          selectedTerm,
          selectedSeries,
          viewMode,
          currentIndex
        })
      );
    } catch (e) {
      // Safe fallback
    }
  }, [hasRestoredSelection, lastSelectionKey, selectedClass, selectedTerm, selectedSeries, viewMode, currentIndex]);
  const hiddenStorageKey = useMemo(() => {
    if (!effectiveSchoolId || !selectedTerm) return null;
    return `classlogs_hidden_subjects_${effectiveSchoolId}_${selectedTerm}`;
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
    if (activeClass) {
      setSelectedClass(activeClass);
    }
    if (activeTerm) {
      setSelectedTerm(activeTerm);
    }
    setSelectedSeries('ALL');
    setCurrentIndex(0);
  }, [isOpen, activeClass, activeTerm]);

  const availableSeriesList = useMemo(() => {
    const clsLower = selectedClass.toLowerCase();
    const isLower = (GENERAL_LOWER_CLASSES || []).some(
      (c) => c.toLowerCase().trim() === clsLower || clsLower.includes(c.toLowerCase().trim())
    );
    if (isLower) return ['N/A'];

    if (clsLower.includes('arts') || clsLower.includes('a1') || clsLower.includes('a2') || clsLower.includes('a3')) {
      return ['ALL', ...((GENERAL_SERIES_CATALOG && GENERAL_SERIES_CATALOG.ARTS) || ['A1', 'A2', 'A3', 'A4', 'A5'])];
    }
    if (clsLower.includes('science') || clsLower.includes('s1') || clsLower.includes('s2') || clsLower.includes('s3')) {
      return ['ALL', ...((GENERAL_SERIES_CATALOG && GENERAL_SERIES_CATALOG.SCIENCE) || ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'])];
    }
    return ['ALL', 'N/A'];
  }, [selectedClass]);

  // ==============================================================================
  // LIVE MULTI-TENANT MASTER QUERY ENGINE (ALWAYS FRESH FROM SUPABASE)
  // ==============================================================================
  const fetchAndCalculateBulkData = useCallback(async () => {
    if (!isOpen || !hasRestoredSelection || !effectiveSchoolId || !selectedClass) return;

    setIsLoading(true);

    try {
      if (effectiveSchoolId) {
        await supabase.rpc('set_active_school', { school_id: effectiveSchoolId });
      }

      const candidateIds = Array.from(
        new Set(
          [
            effectiveSchoolId,
            schoolInfo?.school_id,
            schoolInfo?.id,
            schoolInfo?.active_school_id
          ].filter(Boolean)
        )
      );

      let studentQuery = supabase
        .from('students')
        .select('*')
        .eq('school_id', effectiveSchoolId);

      let schoolQuery = candidateIds.length > 1
        ? supabase.from('school_details').select('*').in('school_id', candidateIds).limit(1).maybeSingle()
        : supabase.from('school_details').select('*').eq('school_id', effectiveSchoolId).maybeSingle();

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

      let fetchedSchoolData = schoolRes.data || null;
   const { data: assignedSchoolRow } = await supabase.from('assigned_schools').select('name').eq('school_id', effectiveSchoolId).maybeSingle();
fetchedSchoolData = { ...(fetchedSchoolData || {}), name: assignedSchoolRow?.name || '' };

      // Fallback by school_details.id if school_id column was stored under id
      if (!fetchedSchoolData && candidateIds.length > 0) {
        const { data: byIdData } = await supabase
          .from('school_details')
          .select('*')
          .in('id', candidateIds)
          .limit(1)
          .maybeSingle();
        if (byIdData) fetchedSchoolData = byIdData;
      }

      setSchoolData(fetchedSchoolData || {});

      const targetClassClean = normalizeClass(selectedClass);

      let filteredStudents = (allStudentsRes.data || []).filter((s) => {
        const sClass = normalizeClass(s.classLevel || s.class_level || s.class_name || s.class || '');
        return sClass === targetClassClean || sClass.includes(targetClassClean) || targetClassClean.includes(sClass);
      });

      if (selectedSeries && selectedSeries !== 'ALL' && selectedSeries !== 'N/A') {
        filteredStudents = filteredStudents.filter((s) => {
          const sSeries = (s.trades_series || s.series || s.trade || '').trim().toLowerCase();
          return sSeries === selectedSeries.trim().toLowerCase();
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

      // STRICT SCHEDULES & CLASS-AWARE TEACHER MAPPING FUNCTION (NO RANDOM BLEEDING)
      const getTeacherForSubject = (subjectName, seriesName = null) => {
        if (!subjectName) return '—';
        const cleanSub = subjectName.toLowerCase().trim();
        const targetSeries = seriesName ? seriesName.toLowerCase().trim() : (selectedSeries && selectedSeries !== 'ALL' && selectedSeries !== 'N/A' ? selectedSeries.toLowerCase().trim() : null);

        const match = teachersData.find((t) => {
          const schedules = t.schedules || t.schedule || t.timetable || {};
          for (const [key, slots] of Object.entries(schedules)) {
            const keySub = key.toLowerCase().trim();
            if (keySub === cleanSub || cleanSub.includes(keySub) || keySub.includes(cleanSub)) {
              if (Array.isArray(slots)) {
                const hasMatchingClassSlot = slots.some((slot) => {
                  const slotClass = normalizeClass(slot.className || slot.classLevel || slot.class || slot.class_name || '');
                  const slotSeries = String(slot.series || slot.trades_series || slot.option || '').toLowerCase().trim();
                  
                  const classMatch = slotClass && (slotClass === targetClassClean || slotClass.includes(targetClassClean) || targetClassClean.includes(slotClass));
                  if (!classMatch) return false;

                  if (targetSeries && targetSeries !== 'all' && targetSeries !== 'n/a') {
                    if (slotSeries && slotSeries !== targetSeries) return false;
                  }

                  return true;
                });
                if (hasMatchingClassSlot) return true;
              }
            }
          }

          const assignments = t.assignments || t.class_assignments || t.assigned_classes || [];
          if (Array.isArray(assignments) && assignments.length > 0) {
            const hasValidAssignment = assignments.some((item) => {
              if (typeof item === 'string') return false;
              const itemSub = String(item.subject || item.subject_name || item.name || '').toLowerCase().trim();
              const itemClass = normalizeClass(item.class || item.class_level || item.classLevel || '');
              const itemSeries = String(item.series || item.trades_series || item.option || '').toLowerCase().trim();

              const subMatch = itemSub === cleanSub || cleanSub.includes(itemSub);
              const classMatch = itemClass && (itemClass === targetClassClean || itemClass.includes(targetClassClean) || targetClassClean.includes(itemClass));
              
              if (!subMatch || !classMatch) return false;

              if (targetSeries && targetSeries !== 'all' && targetSeries !== 'n/a') {
                if (itemSeries && itemSeries !== targetSeries) return false;
              }

              return true;
            });

            if (hasValidAssignment) return true;
          }

          return false;
        });

        return match ? (match.name || match.fullName || match.full_name || '—') : '—';
      };

      const allCoeffRows = coeffRes.data || [];
      const seriesCoeffMap = {};

      allCoeffRows.forEach((row) => {
        const rowClass = normalizeClass(row.classLevel || row.class_level || row.class_name || row.class || '');
        if (rowClass === targetClassClean || rowClass.includes(targetClassClean)) {
          const rSeries = String(row.series || row.trades_series || row.option || 'default').trim().toLowerCase();
          let rawSubs = row.subject_coefficients;
          if (typeof rawSubs === 'string') {
            try { rawSubs = JSON.parse(rawSubs); } catch (e) { rawSubs = null; }
          }
          if (Array.isArray(rawSubs)) {
            seriesCoeffMap[rSeries] = rawSubs.map((item, idx) => {
              const sName = item.name || item.subject_name || item.subject_code || `Subject ${idx + 1}`;
              return {
                id: item.id || `sub_${idx}`,
                subject_name: sName,
                coefficient: Number(item.coefficient || item.coeff || item.coef || item.weight || 1),
                instructor: getTeacherForSubject(sName, rSeries !== 'default' ? rSeries : null)
              };
            });
          }
        }
      });

      const matchedCoeffRow = allCoeffRows.find((row) => {
        const rowClass = normalizeClass(row.classLevel || row.class_level || row.class_name || row.class || '');
        return rowClass === targetClassClean || rowClass.includes(targetClassClean);
      });

      let loadedSubjects = seriesCoeffMap['default'] || Object.values(seriesCoeffMap)[0] || [];
      if (matchedCoeffRow && (!loadedSubjects || loadedSubjects.length === 0)) {
        let rawSubs = matchedCoeffRow.subject_coefficients;
        if (typeof rawSubs === 'string') {
          try { rawSubs = JSON.parse(rawSubs); } catch (e) { rawSubs = null; }
        }
        if (Array.isArray(rawSubs)) {
          loadedSubjects = rawSubs.map((item, idx) => {
            const sName = item.name || item.subject_name || item.subject_code || `Subject ${idx + 1}`;
            return {
              id: item.id || `sub_${idx}`,
              subject_name: sName,
              coefficient: Number(item.coefficient || item.coeff || item.coef || item.weight || 1),
              instructor: getTeacherForSubject(sName)
            };
          });
        }
      }
      setSubjectsList(loadedSubjects);

      const termNumeric = selectedTerm.replace(/[^0-9]/g, '') || '1';
      const termNumInt = Number(termNumeric) || 1;

      let marksQuery = supabase.from('marks').select('*').in('student_id', studentIds);
      if (effectiveSchoolId) marksQuery = marksQuery.eq('school_id', effectiveSchoolId);

      let feesQuery = supabase.from('school_fees').select('*').in('student_id', studentIds);
      if (effectiveSchoolId) feesQuery = feesQuery.eq('school_id', effectiveSchoolId);

      let discQuery = supabase.from('student_term_summaries').select('*').in('student_id', studentIds);
      if (effectiveSchoolId) discQuery = discQuery.eq('school_id', effectiveSchoolId);

      let remQuery = supabase.from('principal_notices').select('*').in('student_id', studentIds);
      if (effectiveSchoolId) remQuery = remQuery.eq('school_id', effectiveSchoolId);

      let attQuery = supabase.from('attendance').select('*').in('student_id', studentIds);
      if (effectiveSchoolId) attQuery = attQuery.eq('school_id', effectiveSchoolId);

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

        const stMarks = classMarksList.filter(
          (m) =>
            (sId && String(m.student_id) === String(sId)) ||
            (sCode && (m.unique_code === sCode || m.code === sCode))
        );

        const stSeries = String(st.trades_series || st.series || '').trim().toLowerCase();
        const studentSubjects = seriesCoeffMap[stSeries] || loadedSubjects;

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
  const cacheKey = `bg_cache_seqmark_${effectiveSchoolId}_${normalizeClass(selectedClass)}_${selectedSeries}_${selectedTerm}`;
  const { name: _ignoredCachedName, ...cacheSafeSchoolData } = fetchedSchoolData || {};
  const payload = {
    schoolData: cacheSafeSchoolData,
    studentsList: filteredStudents,
    subjectsList: loadedSubjects,
    rawProcessedDataMap: baseStudentMap
  };
  setIDBCache(cacheKey, payload);
  try {
    localStorage.setItem(cacheKey, JSON.stringify(payload));
  } catch (storageErr) {
    // QuotaExceededError safely ignored because IndexedDB handles full payloads
  }
}
    } catch (err) {
      console.error('Error in Bulk General Fetch:', err);
    } finally {
      setIsLoading(false);
    }
  }, [isOpen, hasRestoredSelection, effectiveSchoolId, schoolInfo, selectedClass, selectedSeries, selectedTerm]);

  useEffect(() => {
    fetchAndCalculateBulkData();
  }, [fetchAndCalculateBulkData]);

  // Real-time multi-tenant listener on school_details so any name/logo/motto change updates immediately
  useEffect(() => {
    if (!isOpen || !effectiveSchoolId) return;

    const channel = supabase
      .channel(`bulk-general-school-details-${effectiveSchoolId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'school_details',
          filter: `school_id=eq.${effectiveSchoolId}`
        },
        (payload) => {
          if (payload.new) {
            setSchoolData(payload.new);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isOpen, effectiveSchoolId]);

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

      // Tie-aware ranking: identical averages receive the exact same rank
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

    subjectsList.forEach((sub) => {
      const subKey = sub.subject_name.toLowerCase().trim();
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
  // DIRECT VECTOR PDF ENGINE (WITH LOGO & BASE64 SUPPORT)
  // ==============================================================================
  const handleDownloadBulkPDF = async () => {
    const targetStudents =
      viewMode === 'single'
        ? (studentsList[currentIndex] ? [studentsList[currentIndex]] : [])
        : studentsList;

    if (targetStudents.length === 0) return;

    try {
      setIsProcessing(true);
      setStatusMessage('Generating Vector PDF...');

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
      const schoolTitle = rawSchoolName ? rawSchoolName.toUpperCase() : '';

      const rawRegion = String(schoolData.region || schoolInfo?.region || '').trim();
      const regionText = rawRegion
        ? `REGIONAL DELEGATION FOR SECONDARY EDUCATION FOR THE ${rawRegion.toUpperCase()}`
        : '';

      const rawDivision = String(schoolData.division || schoolData.subdivision || schoolInfo?.division || '')
        .replace(/\bdivi+s?ion\b/gi, '')
        .trim();
      const divisionText = rawDivision
        ? `DIVISIONAL DELEGATION FOR ${rawDivision.toUpperCase()}`
        : '';

      const rawPhone = String(schoolData.contact_line || schoolData.phone || schoolInfo?.phone || '').trim();
      const rawEmail = String(schoolData.official_email || schoolData.email || schoolInfo?.email || '').trim();
      const rawLocation = String(schoolData.address_location || schoolInfo?.address || '').trim();
      const contactParts = [];
      if (rawPhone) contactParts.push(`Tel: ${rawPhone}`);
      if (rawEmail) contactParts.push(`Email: ${rawEmail}`);
      if (rawLocation) contactParts.push(`Location: ${rawLocation}`);
      const contactLineText = contactParts.join('  |  ');

      const rawMotto = String(schoolData.motto || schoolInfo?.motto || '').trim();
      const mottoText = rawMotto ? `Motto: "${rawMotto}"` : '';

      targetStudents.forEach((student, index) => {
        if (index > 0) pdf.addPage('a4', 'portrait');

        const sId = student.id;
        const stData = processedDataMap[sId] || {};
        const marksMap = stData.marksMap || {};
        const subjectRanks = stData.subjectRanks || {};
        const studentSubs = stData.visibleSubjects || [];

        const activeClassName = (student.classLevel || student.class_level || selectedClass || '').toLowerCase().trim();
        const isLowerClass = GENERAL_LOWER_CLASSES.some(c => c.toLowerCase().trim() === activeClassName || activeClassName.includes(c.toLowerCase().trim()));
        const isSixthForm = !isLowerClass || activeClassName.includes('sixth') || activeClassName.includes('lower 6') || activeClassName.includes('upper 6') || activeClassName.includes('l6') || activeClassName.includes('u6');

        const sName = student.fullName || student.full_name || student.name || `${student.first_name || ''} ${student.last_name || ''}`.trim();
        const sMatricule = student.unique_code || student.code || student.student_id || student.matricule || '—';

        const paidAmount = Number(stData.feesRecord?.amount_paid || stData.feesRecord?.fees_paid || 0);
        const balanceAmount = Number(stData.feesRecord?.balance || stData.feesRecord?.fee_balance || 0);
        const displayPaid = paidAmount > 0 ? `${paidAmount.toLocaleString()} FCFA` : '—';
        const displayBalance = paidAmount > 0 ? `${balanceAmount.toLocaleString()} FCFA` : '—';

        // Header Box
        const headerBoxHeight = divisionText ? 29 : 26;
        pdf.setDrawColor(203, 213, 225);
        pdf.setFillColor(248, 250, 252);
        pdf.roundedRect(10, 8, 190, headerBoxHeight, 3, 3, 'FD');

        if (base64Logo) {
          try {
            pdf.addImage(base64Logo, 'PNG', 13, 10, 20, headerBoxHeight - 4);
          } catch (imgErr) {
            console.warn('Could not embed logo image into PDF:', imgErr);
          }
        }

        if (schoolTitle) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(14);
          pdf.setTextColor(30, 58, 138);
          pdf.text(schoolTitle, 105, 14, { align: 'center' });
        }

        pdf.setFontSize(8.5);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(37, 99, 235);
        pdf.text(`Academic Year: ${currentAcademicYear}`, 105, 18.5, { align: 'center' });

        let nextHeaderY = 22.5;
        if (regionText) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          pdf.setTextColor(30, 58, 138);
          pdf.text(regionText, 105, nextHeaderY, { align: 'center' });
          nextHeaderY += 4;
        }

        if (divisionText) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          pdf.setTextColor(30, 58, 138);
          pdf.text(divisionText, 105, nextHeaderY, { align: 'center' });
          nextHeaderY += 4;
        }

        if (contactLineText) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8);
          pdf.setTextColor(15, 23, 42);
          pdf.text(contactLineText, 105, Math.max(nextHeaderY + 1, divisionText ? 31.5 : 28), { align: 'center' });
        }

        let currentY = 8 + headerBoxHeight + 2;

        if (mottoText) {
          pdf.setDrawColor(191, 219, 254);
          pdf.setFillColor(239, 246, 255);
          pdf.roundedRect(10, currentY, 190, 10, 2.5, 2.5, 'FD');
          pdf.setFont('helvetica', 'bolditalic');
          pdf.setFontSize(13);
          pdf.setTextColor(30, 58, 138);
          pdf.text(mottoText, 105, currentY + 6.8, { align: 'center', maxWidth: 184 });
          currentY += 12;
        }

        // Report Card Title
        const titleY = currentY;
        pdf.setDrawColor(191, 219, 254);
        pdf.setFillColor(219, 234, 254);
        pdf.roundedRect(10, titleY, 190, 9, 2, 2, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(12);
        pdf.setTextColor(30, 58, 138);
        const termTitle = `ACADEMIC PERFORMANCE RECORD — ${getOrdinalTermWord(currentTermNum).toUpperCase()}`;
        pdf.text(termTitle, 105, titleY + 6.2, { align: 'center' });

        // Student Details Table
        const studentInfoY = titleY + 11;
        autoTable(pdf, {
          startY: studentInfoY,
          margin: { left: 10, right: 10 },
          body: [
            [
              { content: `Student Name: ${sName}`, styles: { fontStyle: 'bold' } },
              { content: `Class: ${selectedClass}` },
              { content: `Section: General Education` },
              { content: `Series: ${student.trades_series || student.series || '—'}` }
            ],
            [
              { content: `Matricule: ${sMatricule}`, styles: { textColor: [30, 58, 138], fontStyle: 'bold' } },
              { content: `Enrolment: ${studentsList.length} Students` },
              { content: `Fees Paid: ${displayPaid}`, styles: { textColor: [4, 120, 87], fontStyle: 'bold' } },
              { content: `Fee Balance: ${displayBalance}`, styles: { textColor: [220, 38, 38], fontStyle: 'bold' } }
            ]
          ],
          theme: 'plain',
          styles: { fontSize: 8, cellPadding: 2 },
          tableLineColor: [203, 213, 225],
          tableLineWidth: 0.2
        });

        // Academic Marks Table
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
            sub.instructor || '—'
          ];
        });

        autoTable(pdf, {
          startY: pdf.lastAutoTable.finalY + 2,
          margin: { left: 10, right: 10 },
          head: [['Subject Name', 'Coef', seqFirstLabel, seqSecondLabel, 'Term Score', 'Total Marks', 'Grade', 'Rank', 'Instructor']],
          body: tableData,
          theme: 'grid',
          headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold', halign: 'center' },
          bodyStyles: { fontSize: 7.5, cellPadding: 1.4 },
          columnStyles: {
            0: { fontStyle: 'bold', halign: 'left' },
            1: { halign: 'center' },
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

        // Summary Stats Bar
        const summaryY = pdf.lastAutoTable.finalY + 3;
        pdf.setFillColor(30, 58, 138);
        pdf.roundedRect(10, summaryY, 190, 9, 2, 2, 'F');

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(191, 219, 254);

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

        // Discipline & Remarks Section
        const discY = summaryY + 11;
        autoTable(pdf, {
          startY: discY,
          margin: { left: 10, right: 10 },
          body: [
            [
              {
                content: `DISCIPLINE & CONDUCT\nUnjustified Absences: ${stData.disciplineRecord?.absences ?? 0} times\nTardiness: ${stData.disciplineRecord?.latecomings || stData.disciplineRecord?.tardiness || 0} times\nRemark: ${stData.disciplineRecord?.remarks ? `"${stData.disciplineRecord.remarks}"` : ''}`,
                styles: { cellWidth: 93 }
              },
              {
                content: `PRINCIPAL REMARKS\n${stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text ? `"${stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text}"` : ''}`,
                styles: { cellWidth: 93 }
              }
            ]
          ],
          theme: 'grid',
          styles: { fontSize: 7, cellPadding: 2 },
          tableLineColor: [203, 213, 225],
          tableLineWidth: 0.2
        });

        // Signatures Block
        const sigY = pdf.lastAutoTable.finalY + 10;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(30, 41, 59);

        pdf.text('VICE-PRINCIPAL / SENIOR MASTER', 50, sigY, { align: 'center' });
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

      pdf.save(`${filePrefix}_${selectedTerm}_Report_Card${viewMode === 'single' ? '' : 's'}.pdf`);
    } catch (err) {
      console.error('Error generating vector PDF:', err);
      alert('Failed to generate PDF file directly.');
    } finally {
      setIsProcessing(false);
      setStatusMessage('');
    }
  };

  if (!isOpen) return null;

  const currentStudent = studentsList[currentIndex] || {};

  const renderSingleCard = (student, index) => {
    const sId = student.id;
    const stData = processedDataMap[sId] || {};
    const marksMap = stData.marksMap || {};
    const subjectRanks = stData.subjectRanks || {};
    const allStudentSubs = stData.studentSubjects || [];
    const hiddenList = stData.hiddenList || [];

    const activeClassName = (student.classLevel || student.class_level || selectedClass || '').toLowerCase().trim();
    const isLowerClass = GENERAL_LOWER_CLASSES.some(c => c.toLowerCase().trim() === activeClassName || activeClassName.includes(c.toLowerCase().trim()));
    const isSixthForm = !isLowerClass || activeClassName.includes('sixth') || activeClassName.includes('lower 6') || activeClassName.includes('upper 6') || activeClassName.includes('l6') || activeClassName.includes('u6');

    const sName = student.fullName || student.full_name || student.name || `${student.first_name || ''} ${student.last_name || ''}`.trim();
    const sMatricule = student.unique_code || student.code || student.student_id || student.matricule || '—';

    const paidAmount = Number(stData.feesRecord?.amount_paid || stData.feesRecord?.fees_paid || 0);
    const balanceAmount = Number(stData.feesRecord?.balance || stData.feesRecord?.fee_balance || 0);
    const displayPaid = paidAmount > 0 ? `${paidAmount.toLocaleString()} FCFA` : '—';
    const displayBalance = paidAmount > 0 ? `${balanceAmount.toLocaleString()} FCFA` : '—';

    const logoSrc = schoolData.logo_url || schoolData.logo || schoolData.school_logo || schoolData.badge_url || schoolData.image_url || schoolInfo?.logo_url || schoolInfo?.logo || null;
    const photoSrc = student.picture || student.photo_url || student.passport_photo || student.image || null;

    const configuredSchoolName = String(schoolData.name || schoolData.institution_name || schoolInfo?.name || '').trim();
    const configuredRegion = String(schoolData.region || schoolInfo?.region || '').trim();
    const configuredDivision = String(schoolData.division || schoolData.subdivision || schoolInfo?.division || '').trim();
    const configuredPhone = String(schoolData.contact_line || schoolData.phone || schoolInfo?.phone || '').trim();
    const configuredEmail = String(schoolData.official_email || schoolData.email || schoolInfo?.email || '').trim();
    const configuredLocation = String(schoolData.address_location || schoolInfo?.address || '').trim();
    const configuredMotto = String(schoolData.motto || schoolInfo?.motto || '').trim();

    const overallRankIsPass = stData.termAverage !== null ? isPassingRankScore(Number(stData.termAverage), isSixthForm) : null;

    return (
      <div
        key={sId || index}
        className="bulk-student-card-render print-page-card bg-white text-slate-800 p-3 sm:p-5 rounded-3xl shadow-2xl border border-slate-300 max-w-4xl w-full mx-auto space-y-2.5"
      >
        {/* HEADER SECTION WITH FRAMED SCHOOL LOGO */}
        <div className="border border-slate-300 bg-blue-50/20 rounded-2xl p-2.5 shadow-sm flex flex-col sm:flex-row items-center gap-3 sm:gap-4">
          <div className="w-20 h-20 sm:w-24 sm:h-24 border-2 border-blue-900/20 rounded-xl bg-white flex items-center justify-center shrink-0 overflow-hidden p-1 shadow-md">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt="School Logo"
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  const fallback = e.currentTarget.nextSibling;
                  if (fallback) fallback.style.display = 'flex';
                }}
              />
            ) : null}
            <div className={`flex flex-col items-center justify-center text-blue-900 text-center ${logoSrc ? 'hidden' : 'flex'}`}>
              <svg className="w-9 h-9 text-blue-800 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 14l9-5-9-5-9 5 9 5z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0112 20.055a11.952 11.952 0 01-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
              </svg>
              <span className="text-[8px] font-black uppercase tracking-tighter text-blue-900">SCHOOL LOGO</span>
            </div>
          </div>

          <div className="flex-1 w-full border border-slate-300 rounded-xl bg-white divide-y divide-slate-200 text-center">
            <div className="p-1">
              {configuredSchoolName && (
                <h1 className="text-base sm:text-xl font-black text-blue-800 uppercase tracking-tight break-words">
                  {configuredSchoolName}
                </h1>
              )}
              <p className="text-[10px] sm:text-xs font-semibold text-blue-600">
                Academic Year: {currentAcademicYear}
              </p>
            </div>
            {(configuredRegion || configuredDivision) && (
              <div className="p-0.5 bg-blue-50/50">
                {configuredRegion && (
                  <p className="text-[9px] sm:text-xs font-black text-blue-900 uppercase tracking-tight">
                    REGIONAL DELEGATION FOR SECONDARY EDUCATION FOR THE {configuredRegion.toUpperCase()}
                  </p>
                )}
                {configuredDivision && (
                  <p className="text-[9px] sm:text-xs font-black text-blue-900 uppercase tracking-tight">
                    DIVISIONAL DELEGATION FOR {configuredDivision.toUpperCase()}
                  </p>
                )}
              </div>
            )}
            {(configuredPhone || configuredEmail || configuredLocation) && (
              <div className="p-1 flex justify-center items-center gap-x-2 sm:gap-x-4 text-[10px] sm:text-sm font-bold text-blue-950 flex-wrap">
                {configuredPhone && <span>Tel: {configuredPhone}</span>}
                {configuredEmail && <span>Email: {configuredEmail}</span>}
                {configuredLocation && <span>Location: {configuredLocation}</span>}
              </div>
            )}
          </div>
        </div>

        {/* MOTTO BANNER (LARGE FULL-WIDTH) */}
        {configuredMotto && (
          <div className="w-full py-2.5 px-4 bg-blue-100/50 border border-blue-200 rounded-xl text-center shadow-sm">
            <p className="text-base sm:text-xl font-serif italic font-extrabold text-blue-950 tracking-wide">
              Motto: "{configuredMotto}"
            </p>
          </div>
        )}

        <div className="p-2 bg-blue-100/60 border border-blue-200 rounded-xl text-center shadow-sm">
          <h2 className="text-sm sm:text-lg font-serif font-extrabold text-blue-900 tracking-wider uppercase">
            ACADEMIC PERFORMANCE RECORD — {getOrdinalTermWord(currentTermNum).toUpperCase()}
          </h2>
        </div>

        {/* STUDENT INFO BOX */}
        <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 items-center bg-slate-50 p-2 sm:p-3 rounded-xl border border-slate-200">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-slate-200 border border-slate-300 flex items-center justify-center shrink-0 overflow-hidden shadow-inner">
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
          <div className="flex-1 w-full grid grid-cols-2 sm:grid-cols-4 gap-y-1 gap-x-3 text-[10px]">
            <div><span className="text-slate-400 block text-[8px] uppercase font-bold">Student Name</span><strong className="text-slate-900 block truncate">{sName}</strong></div>
            <div><span className="text-slate-400 block text-[8px] uppercase font-bold">Class</span><strong className="text-slate-900 block">{selectedClass}</strong></div>
            <div><span className="text-slate-400 block text-[8px] uppercase font-bold">Section</span><strong className="text-slate-900 block">General Education</strong></div>
            <div><span className="text-slate-400 block text-[8px] uppercase font-bold">Series / Option</span><strong className="text-slate-900 block">{student.trades_series || student.series || '—'}</strong></div>
            <div className="pt-0.5 border-t border-slate-200"><span className="text-slate-400 block text-[8px] uppercase font-bold">Matricule</span><strong className="text-blue-800 font-mono block">{sMatricule}</strong></div>
            <div className="pt-0.5 border-t border-slate-200"><span className="text-slate-400 block text-[8px] uppercase font-bold">Enrolment</span><strong className="text-slate-900 block">{studentsList.length} Students</strong></div>
            <div className="pt-0.5 border-t border-slate-200 text-left sm:text-right"><span className="text-slate-400 block text-[8px] uppercase font-bold">Fees Paid</span><strong className="text-emerald-700 block">{displayPaid}</strong></div>
            <div className="pt-0.5 border-t border-slate-200 text-left sm:text-right"><span className="text-slate-400 block text-[8px] uppercase font-bold">Fee Balance</span><strong className="text-red-600 block">{displayBalance}</strong></div>
          </div>
        </div>

        <div className="overflow-x-auto -mx-1 sm:mx-0">
          <table className="w-full text-left text-[10px] border border-slate-300 rounded-lg overflow-hidden min-w-[640px] sm:min-w-full">
            <thead className="bg-slate-900 text-white uppercase text-[8px] tracking-wider">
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
            <tbody className="divide-y divide-slate-200 bg-white text-[10px]">
              {allStudentSubs.length === 0 ? (
                <tr><td colSpan="9" className="p-2.5 text-center text-slate-400 italic">No subject coefficients configured for this series/class.</td></tr>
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
                      : 'text-blue-700 font-bold';

                  return (
                    <tr
                      key={`subj_row_${student.id || index}_${idx}_${sub.subject_name}`}
                      onClick={() => toggleHighlightSubject(sId, sub.subject_name)}
                      title={
                        isHighlightedHidden
                          ? 'Highlighted (will NOT print) — Click to unhighlight'
                          : 'Click to highlight & exclude from print'
                      }
                      className={
                        isHighlightedHidden
                          ? 'no-print bg-amber-200/90 text-amber-950 line-through decoration-red-600 cursor-pointer transition-colors'
                          : 'hover:bg-slate-100 cursor-pointer transition-colors'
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
                      <td className="p-1 text-center font-bold">{coef}</td>
                      <td className={`p-1 text-center ${seq1TextColor}`}>{isSeq1Valid ? seq1 : '—'}</td>
                      <td className={`p-1 text-center ${seq2TextColor}`}>{isSeq2Valid ? seq2 : '—'}</td>
                      <td className={`p-1 text-center ${scoreTextColor}`}>{isScoreValid ? score : '—'}</td>
                      <td className={`p-1 text-center font-black ${scoreTextColor}`}>
                        {totalScoreVal !== null ? `${totalScoreVal} / ${maxPossible}` : '—'}
                      </td>
                      <td className={`p-1 text-center ${gradeTextColor}`}>{calculatedGrade}</td>
                      <td className={`p-1 text-center ${rankTextColor}`}>{rawRank ? getOrdinalSuffix(rawRank) : '—'}</td>
                      <td className="p-1 text-slate-600 truncate max-w-[100px]">{sub.instructor || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 bg-blue-900 text-white p-2 rounded-xl text-center">
          <div><span className="text-[8px] text-blue-200 uppercase block font-semibold">Total Points</span><strong className="text-xs sm:text-sm">{stData.totalCoef > 0 ? `${stData.totalPoints?.toFixed(1)} / ${stData.totalCoef * 20}` : '—'}</strong></div>
          <div><span className="text-[8px] text-blue-200 uppercase block font-semibold">Term Average</span><strong className="text-xs sm:text-base font-black text-amber-300">{stData.termAverage ? `${stData.termAverage} / 20` : '—'}</strong></div>
          <div>
            <span className="text-[8px] text-blue-200 uppercase block font-semibold">Student Rank</span>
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
          <div><span className="text-[8px] text-blue-200 uppercase block font-semibold">Class Avg</span><strong className="text-xs sm:text-sm">{classAverage ? `${classAverage} / 20` : '—'}</strong></div>
          <div className="col-span-2 sm:col-span-1"><span className="text-[8px] text-blue-200 uppercase block font-semibold">Status</span><strong className={`text-xs sm:text-sm font-extrabold ${stData.termStatus === 'Passed' ? 'text-emerald-400' : stData.termStatus === 'Failed' ? 'text-red-400' : 'text-slate-300'}`}>{stData.termStatus || '—'}</strong></div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
          <div className="p-2.5 sm:p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
            <span className="font-extrabold text-slate-900 uppercase block text-[9px]">Discipline & Conduct</span>
            <p className="text-slate-600">Unjustified Absences: <strong className="text-slate-900">{stData.disciplineRecord?.absences ?? 0} times</strong></p>
            <p className="text-slate-600">Tardiness: <strong className="text-slate-900">{stData.disciplineRecord?.latecomings || stData.disciplineRecord?.tardiness || 0} times</strong></p>
            <p className="text-slate-700 italic text-[9px] truncate">{stData.disciplineRecord?.remarks ? `"${stData.disciplineRecord.remarks}"` : ''}</p>
          </div>
          <div className="p-2.5 sm:p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-0.5">
            <span className="font-extrabold text-slate-900 uppercase block text-[9px]">Principal Remarks</span>
            <p className="text-slate-700 italic text-[10px] min-h-[20px]">
              {stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text ? `"${stData.adminRemarks?.remark_text || stData.adminRemarks?.notice_text}"` : ''}
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-300 grid grid-cols-2 gap-4 sm:gap-6 text-center text-[10px]">
          <div className="space-y-4">
            <p className="font-bold text-slate-800 uppercase text-[9px]">Vice-Principal / Senior Master</p>
            <div className="border-b border-dashed border-slate-400 mx-2 sm:mx-4"></div>
            <p className="text-[8px] text-slate-400 italic">Signature & Stamp</p>
          </div>
          <div className="space-y-4">
            <p className="font-bold text-slate-800 uppercase text-[9px]">The Principal</p>
            <div className="border-b border-dashed border-slate-400 mx-2 sm:mx-4"></div>
            <p className="text-[8px] text-slate-400 italic">Signature & Stamp</p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 flex flex-col items-center justify-start overflow-y-auto p-2 sm:p-4 print:p-0 print:bg-white print:overflow-visible">
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          .print-container-root, .print-container-root * {
            visibility: visible;
          }
          .print-container-root {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: white !important;
          }
          .no-print {
            display: none !important;
          }
          .print-page-card {
            page-break-before: always;
            page-break-after: always;
            break-before: page;
            break-after: page;
            page-break-inside: avoid;
            break-inside: avoid;
            margin: 0 auto !important;
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
            padding: 4mm 6mm !important;
            width: 100% !important;
            max-width: 100% !important;
          }
          .print-page-card:first-child {
            page-break-before: avoid;
            break-before: avoid;
          }
          @page {
            size: A4 portrait;
            margin: 0;
          }
        }
      `}</style>

      {/* TOOLBAR CONTROLS */}
      <div className="no-print w-full max-w-5xl bg-slate-900 border border-slate-700 rounded-2xl p-3 sm:p-4 mb-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4 text-white sticky top-2 z-10 shadow-2xl">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-emerald-400 flex items-center gap-2">
            📄 Bulk General Education — <span className="text-white">{selectedClass}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Class Enrolment: <span className="text-emerald-400 font-bold">{studentsList.length} Students</span> | Term: <span className="text-white font-medium">{selectedTerm}</span>
          </p>
          <p className="text-[11px] text-amber-300/90 mt-1">
            <strong>Note:</strong> Total points and averages reflect only the subjects a student offers. To exclude an unoffered subject from printing, click its row to highlight it; click again to unhighlight.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">
          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-slate-400 font-medium">Class Level</label>
            <select
              value={selectedClass}
              onChange={(e) => { setSelectedClass(e.target.value); setSelectedSeries('ALL'); setCurrentIndex(0); }}
              className="cursor-pointer relative z-20 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-medium focus:border-emerald-500 focus:outline-none max-w-[140px] sm:max-w-[170px] truncate"
            >
              {(GENERAL_CLASSES_CATALOG || []).map((cls) => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-slate-400 font-medium">Series / Option</label>
            <select
              value={selectedSeries}
              onChange={(e) => { setSelectedSeries(e.target.value); setCurrentIndex(0); }}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-medium focus:border-emerald-500 focus:outline-none max-w-[120px] sm:max-w-[150px] truncate"
            >
              {availableSeriesList.map((s) => (
                <option key={s} value={s}>{s === 'ALL' ? 'All Series' : s}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-0.5">
            <label className="text-[10px] text-slate-400 font-medium">Evaluation Term</label>
            <select
              value={selectedTerm}
              onChange={(e) => { setSelectedTerm(e.target.value); setCurrentIndex(0); }}
              className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-medium focus:border-emerald-500 focus:outline-none"
            >
              <option value="Term 1">Term 1</option>
              <option value="Term 2">Term 2</option>
              <option value="Term 3">Term 3</option>
            </select>
          </div>

          <div className="flex items-center bg-slate-800 rounded-xl p-1 border border-slate-700 self-end">
            <button
              type="button"
              onClick={() => setViewMode('single')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                viewMode === 'single' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Single Card
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                viewMode === 'all' ? 'bg-emerald-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Full Class ({studentsList.length})
            </button>
          </div>

          {viewMode === 'single' && studentsList.length > 0 && (
            <div className="flex items-center gap-1.5 self-end">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => prev - 1)}
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs hover:bg-slate-700 disabled:opacity-40"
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
                className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs hover:bg-slate-700 disabled:opacity-40"
              >
                Next ▶
              </button>
            </div>
          )}

          <div className="flex items-center gap-2 self-end">
            <button
              type="button"
              disabled={isProcessing || studentsList.length === 0}
              onClick={handleDownloadBulkPDF}
              className="px-2 sm:px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow transition-all flex items-center gap-1 shrink-0 disabled:opacity-50"
              title={viewMode === 'single' ? 'Download Current Student PDF' : 'Download Full Class Vector PDF'}
            >
              <span className="text-sm">📥</span>
              <span className="hidden sm:inline">
                {isProcessing
                  ? statusMessage || 'Downloading...'
                  : viewMode === 'single'
                  ? 'Download Current PDF'
                  : 'Download Vector PDF'}
              </span>
              <span className="inline sm:hidden">
                {isProcessing ? '...' : 'PDF'}
              </span>
            </button>

            <button
              type="button"
              disabled={studentsList.length === 0}
              onClick={() => window.print()}
              className="px-3 sm:px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50"
            >
              <span>🖨️</span> {viewMode === 'single' ? 'Print Card' : 'Print Full Class'}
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

      <div className="print-container-root w-full flex flex-col items-center gap-8 pb-12">
        {isLoading ? (
          <div className="no-print bg-slate-900 border border-slate-800 text-slate-300 p-8 rounded-2xl text-center max-w-md my-auto shadow-2xl">
            <p className="font-semibold text-base mb-1 animate-pulse text-emerald-400">Loading General Education Class...</p>
            <p className="text-xs text-slate-400">Calculating averages and positions for {selectedClass}.</p>
          </div>
        ) : studentsList.length === 0 ? (
          <div className="no-print bg-slate-900 border border-slate-800 text-slate-300 p-8 rounded-2xl text-center max-w-md my-auto shadow-2xl">
            <p className="font-semibold text-base mb-1 text-white">No Students Enrolled</p>
            <p className="text-xs text-slate-400">
              No students found for <span className="text-emerald-400 font-semibold">{selectedClass}</span>.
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