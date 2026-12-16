'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../../../lib/supabase';
import { getCurrentAcademicYear } from '../../../../lib/academicYear';

import { 
  TECHNICAL_INDUSTRIAL_CATALOG, 
  INDUSTRIAL_TRADE_SERIES 
} from '../../page';

// ==============================================================================
// INDEXEDDB & SAFE STORAGE HELPERS (NO QUOTA EXCEEDED ERRORS)
// ==============================================================================
const IDB_NAME = 'ClassLogsIndustrialMarkSheetDB';
const IDB_STORE = 'ind_marksheet_cache';

const openIndMarkSheetDB = () => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      resolve(null);
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
};

const idbGetInd = async (key) => {
  try {
    const db = await openIndMarkSheetDB();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

const idbSetInd = async (key, val) => {
  try {
    const db = await openIndMarkSheetDB();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(val, key);
  } catch {
    // Silent catch
  }
};

function safeSetStorage(key, val) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, val);
  } catch {
    try {
      Object.keys(localStorage).forEach((k) => {
        if (
          k.startsWith('ind_sheet_') ||
          k.startsWith('ind_marksheet_') ||
          k.startsWith('tc_marksheet_') ||
          k.startsWith('nsuh_marksheet_') ||
          k.startsWith('bg_cache_') ||
          k.startsWith('bc_cache_') ||
          k.startsWith('bi_cache_')
        ) {
          localStorage.removeItem(k);
        }
      });
      localStorage.setItem(key, val);
    } catch {
      // IndexedDB already stores full cache safely
    }
  }
}

export default function TechnicalIndustrialMarkSheet({
  activeSchool,
  classLevel,
  selectedTerm = 'Term 1',
  mockComponent,
  selectedTrade = 'ALL'
}) {
  const schoolId = activeSchool?.id || activeSchool?.school_id || '';
  const academicYear = getCurrentAcademicYear();
  const [showMockModal, setShowMockModal] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);

  const STORAGE_KEY_PREFIX = `ind_marksheet_${schoolId}_`;

  const [currentClassLevel, setCurrentClassLevel] = useState(() => {
    if (typeof window !== 'undefined' && schoolId) {
      return localStorage.getItem(`${STORAGE_KEY_PREFIX}class`) || classLevel || TECHNICAL_INDUSTRIAL_CATALOG[0] || '';
    }
    return classLevel || TECHNICAL_INDUSTRIAL_CATALOG[0] || '';
  });

  const [currentTerm, setCurrentTerm] = useState(() => {
    if (typeof window !== 'undefined' && schoolId) {
      return localStorage.getItem(`${STORAGE_KEY_PREFIX}term`) || selectedTerm;
    }
    return selectedTerm;
  });

  const [currentTrade, setCurrentTrade] = useState(() => {
    if (typeof window !== 'undefined' && schoolId) {
      return localStorage.getItem(`${STORAGE_KEY_PREFIX}trade`) || selectedTrade || 'ALL';
    }
    return selectedTrade || 'ALL';
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [studentsData, setStudentsData] = useState([]);
  const [subjectsList, setSubjectsList] = useState([]);
  const [tradeSubjectsMap, setTradeSubjectsMap] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [selectedRowIds, setSelectedRowIds] = useState([]);

  useEffect(() => {
    if (classLevel) setCurrentClassLevel(classLevel);
    if (selectedTerm) setCurrentTerm(selectedTerm);
    if (selectedTrade) setCurrentTrade(selectedTrade);
  }, [classLevel, selectedTerm, selectedTrade]);

  useEffect(() => {
    if (typeof window !== 'undefined' && schoolId) {
      safeSetStorage(`${STORAGE_KEY_PREFIX}class`, currentClassLevel);
      safeSetStorage(`${STORAGE_KEY_PREFIX}term`, currentTerm);
      safeSetStorage(`${STORAGE_KEY_PREFIX}trade`, currentTrade);
    }
  }, [currentClassLevel, currentTerm, currentTrade, schoolId, STORAGE_KEY_PREFIX]);

  const getSequenceFields = useCallback((term) => {
    if (term === 'Term 2') return { seqA: 'seq3_mark', seqB: 'seq4_mark' };
    if (term === 'Term 3') return { seqA: 'seq5_mark', seqB: 'seq6_mark' };
    return { seqA: 'seq1_mark', seqB: 'seq2_mark' };
  }, []);

  // Pro-rata evaluation: penalizes no student for missing evaluations
  const calculateProRataSubjectMark = (marksObj, seqAKey, seqBKey) => {
    if (!marksObj) return null;

    const rawA = marksObj[seqAKey];
    const rawB = marksObj[seqBKey];

    const valA = rawA !== undefined && rawA !== null && rawA !== '' ? parseFloat(rawA) : NaN;
    const valB = rawB !== undefined && rawB !== null && rawB !== '' ? parseFloat(rawB) : NaN;

    const hasA = !isNaN(valA);
    const hasB = !isNaN(valB);

    if (hasA && hasB) return (valA + valB) / 2;
    if (hasA) return valA;
    if (hasB) return valB;
    
    return null;
  };

  // Toggle multi-row highlighting
  const handleRowClick = (studentId, e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      setSelectedRowIds((prev) =>
        prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
      );
    } else {
      setSelectedRowIds((prev) =>
        prev.includes(studentId) && prev.length === 1 ? [] : [studentId]
      );
    }
  };

  const loadIndustrialData = useCallback(async () => {
    if (!schoolId || !currentClassLevel) {
      setSubjectsList([]);
      setStudentsData([]);
      return;
    }

    const cacheKey = `ind_marksheet_${schoolId}_${currentClassLevel}_${currentTerm}_${currentTrade}_${academicYear}`;

    // 1. Instant Hydration from IndexedDB (fallback to localStorage)
    let cachedPayload = await idbGetInd(cacheKey);
    if (!cachedPayload && typeof window !== 'undefined') {
      try {
        const lsRaw = localStorage.getItem(cacheKey);
        if (lsRaw) cachedPayload = JSON.parse(lsRaw);
      } catch {
        // Ignore parse error
      }
    }

    if (cachedPayload && Array.isArray(cachedPayload.students) && cachedPayload.students.length > 0) {
      if (cachedPayload.subjects) setSubjectsList(cachedPayload.subjects);
      if (cachedPayload.tradeMap) setTradeSubjectsMap(cachedPayload.tradeMap);
      setStudentsData(cachedPayload.students);
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }

    try { 
      // 2. Fetch ALL subject_coefficients rows for this school & classLevel
      const { data: coefRows, error: coefErr } = await supabase
        .from('class_coefficients')
        .select('trades_series, subject_coefficients')
        .eq('school_id', schoolId)
        .eq('classLevel', currentClassLevel.trim());

      if (coefErr) throw coefErr;

      const perTradeMap = {};
      (coefRows || []).forEach((row) => {
        const tradeKey = String(row.trades_series || 'FOUNDATIONAL').trim();
        let rawSubs = row.subject_coefficients;
        if (typeof rawSubs === 'string') {
          try { rawSubs = JSON.parse(rawSubs); } catch { rawSubs = []; }
        }
        if (Array.isArray(rawSubs)) {
          perTradeMap[tradeKey.toLowerCase()] = rawSubs.map((s, idx) => ({
            id: s.id || `sub_${tradeKey}_${idx}`,
            subject_name: s.name || s.subject_name || s.subject_code || '',
            coefficient: parseFloat(s.coefficient || s.coef || 1)
          }));
        }
      });

      setTradeSubjectsMap(perTradeMap);

      let mappedSubjects = [];
      if (currentTrade && currentTrade !== 'ALL') {
        const tKey = currentTrade.trim().toLowerCase();
        mappedSubjects =
          perTradeMap[tKey] ||
          perTradeMap['foundational'] ||
          perTradeMap['n/a'] ||
          Object.values(perTradeMap)[0] ||
          [];
      } else {
        // ALL Industrial Trades: merge configured subjects across all trades cleanly
        const seenNames = new Set();
        Object.values(perTradeMap).forEach((subArr) => {
          subArr.forEach((sub) => {
            const normName = (sub.subject_name || '').toLowerCase().trim();
            if (normName && !seenNames.has(normName)) {
              seenNames.add(normName);
              mappedSubjects.push(sub);
            }
          });
        });
      }

      setSubjectsList(mappedSubjects);

      // 3. Fetch Technical Industrial students directly by school_id & classLevel
      let studentQuery = supabase
        .from('students')
        .select('*')
        .eq('school_id', schoolId)
        .eq('classLevel', currentClassLevel.trim());

      if (currentTrade && currentTrade !== 'ALL') {
        studentQuery = studentQuery.eq('trades_series', currentTrade);
      }

      const { data: students, error: studErr } = await studentQuery.order('fullName', { ascending: true });
      if (studErr) throw studErr;

      // 4. Fetch marks
      const studentIds = (students || []).map((s) => s.id);
      let marksData = [];

      if (studentIds.length > 0) {
        const { data: marks, error: markErr } = await supabase
          .from('marks')
          .select('*')
          .eq('school_id', schoolId)
          .eq('academic_year', academicYear)
          .eq('term', currentTerm)
          .in('student_id', studentIds);

        if (markErr) console.warn('Notice loading industrial marks:', markErr.message);
        marksData = marks || [];
      }

      const marksMap = new Map();
      marksData.forEach((m) => {
        if (!m.student_id) return;
        if (!marksMap.has(m.student_id)) marksMap.set(m.student_id, []);
        marksMap.get(m.student_id).push(m);
      });

      const structuredStudents = (students || []).map((st) => ({
        ...st,
        fullName: st.fullName || st.full_name || '',
        uniqueCode: st.unique_code || '—',
        marks: marksMap.get(st.id) || []
      }));

      setStudentsData(structuredStudents);

      const cachePayload = {
        subjects: mappedSubjects,
        tradeMap: perTradeMap,
        students: structuredStudents,
        timestamp: Date.now()
      };
      await idbSetInd(cacheKey, cachePayload);
      safeSetStorage(cacheKey, JSON.stringify(cachePayload));
    } catch (err) {
      console.error('Error loading Technical Industrial Mark Sheet:', err);
    } finally {
      setIsLoading(false);
    }
  }, [schoolId, currentClassLevel, currentTerm, currentTrade, academicYear]);

  useEffect(() => {
    loadIndustrialData();
  }, [loadIndustrialData]);

  // Real-time Supabase Subscription for live automatic updates
  useEffect(() => {
    if (!schoolId) return;

    const channel = supabase
      .channel(`realtime_ind_marks_${schoolId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'marks',
          filter: `school_id=eq.${schoolId}`
        },
        () => {
          loadIndustrialData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [schoolId, loadIndustrialData]);

  // Handle live mark input & instant save to Supabase
  const handleMarkChange = async (student, subjectName, seqColumn, rawVal) => {
    if (!schoolId) return;

    // Strictly preserve 0 as numeric 0; only empty string becomes null
    const parsedVal = rawVal === '' ? null : Math.min(20, Math.max(0, parseFloat(rawVal) || 0));

    const updatedStudents = studentsData.map((s) => {
      if (s.id === student.id) {
        const currentMarks = [...(s.marks || [])];
        const markIndex = currentMarks.findIndex((m) => m.subject_name === subjectName);

        if (markIndex > -1) {
          currentMarks[markIndex] = { ...currentMarks[markIndex], [seqColumn]: parsedVal };
        } else {
          currentMarks.push({
            school_id: schoolId,
            student_id: student.id,
            subject_name: subjectName,
            term: currentTerm,
            academic_year: academicYear,
            [seqColumn]: parsedVal
          });
        }
        return { ...s, marks: currentMarks };
      }
      return s;
    });

    setStudentsData(updatedStudents);

    const cacheKey = `ind_marksheet_${schoolId}_${currentClassLevel}_${currentTerm}_${currentTrade}_${academicYear}`;
    const cachePayload = {
      subjects: subjectsList,
      tradeMap: tradeSubjectsMap,
      students: updatedStudents,
      timestamp: Date.now()
    };
    await idbSetInd(cacheKey, cachePayload);
    safeSetStorage(cacheKey, JSON.stringify(cachePayload));

    // Invalidate report card caches so Bulk Industrial Report Card reflects changes immediately
    if (typeof window !== 'undefined') {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('bg_cache_') || k.startsWith('bc_cache_') || k.startsWith('bi_cache_')) {
          localStorage.removeItem(k);
        }
      });
    }

    try {
      await supabase.from('marks').upsert(
        {
          school_id: schoolId,
          student_id: student.id,
          subject_name: subjectName,
          term: currentTerm,
          academic_year: academicYear,
          [seqColumn]: parsedVal
        },
        {
          onConflict: 'school_id,student_id,subject_name,term,academic_year'
        }
      );
    } catch (err) {
      console.error('Error persisting industrial mark:', err);
    }
  };

  const filteredStudents = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return studentsData;
    return studentsData.filter(
      (st) => st.fullName.toLowerCase().includes(q) || st.uniqueCode.toLowerCase().includes(q)
    );
  }, [studentsData, searchTerm]);

  const { seqA, seqB } = getSequenceFields(currentTerm);

  function getOrdinalSuffix(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
  }

  // Calculate per-student metrics and specific status categories
  const studentsWithMetrics = useMemo(() => {
    const calculated = filteredStudents.map((st) => {
      let totalCoef = 0;
      let weightedSum = 0;
      let entriesCount = 0;

      const stTradeKey = String(st.trades_series || '').trim().toLowerCase();
      const studentSpecificSubs =
        (currentTrade === 'ALL' && stTradeKey && tradeSubjectsMap[stTradeKey]) || subjectsList;

      studentSpecificSubs.forEach((sub) => {
        const sName = sub.subject_name || sub.subject_code;
        const coef = parseFloat(sub.coefficient || 1);
        const mRecord = st.marks?.find((m) => m.subject_name === sName) || {};
        const avg = calculateProRataSubjectMark(mRecord, seqA, seqB);

        if (avg !== null) {
          weightedSum += avg * coef;
          totalCoef += coef;
          entriesCount += 1;
        }
      });

      const studentAvg = totalCoef > 0 ? weightedSum / totalCoef : null;

      let status = 'Pending';
      if (entriesCount > 0 && studentAvg !== null) {
        status = studentAvg >= 10 ? 'Passed' : 'Failed';
      }

      return {
        ...st,
        totalCoef,
        studentAvg,
        numericAvg: studentAvg,
        formattedAvg: studentAvg !== null ? studentAvg.toFixed(2) : '-',
        status
      };
    });

    const sorted = [...calculated]
      .filter((s) => s.studentAvg !== null)
      .sort((a, b) => b.studentAvg - a.studentAvg);

    return calculated.map((st) => {
      if (st.studentAvg === null) return { ...st, rank: '-' };
      const rankIndex = sorted.findIndex((s) => s.id === st.id) + 1;
      return { ...st, rank: `${rankIndex}${getOrdinalSuffix(rankIndex)}` };
    });
  }, [filteredStudents, subjectsList, tradeSubjectsMap, currentTrade, seqA, seqB]);

  // Calculate dynamic subject stats and overall class average
  const { subjectStats, classAvg } = useMemo(() => {
    if (!filteredStudents.length || !subjectsList.length) return { subjectStats: {}, classAvg: '-' };

    const subjectStatsMap = {};
    let totalStudentAveragesSum = 0;
    let studentsWithAvgCount = 0;

    subjectsList.forEach((sub) => {
      const sName = sub.subject_name || sub.subject_code;
      let sum = 0;
      let count = 0;
      let passCount = 0;

      filteredStudents.forEach((st) => {
        const mRecord = st.marks?.find((m) => m.subject_name === sName) || {};
        const avg = calculateProRataSubjectMark(mRecord, seqA, seqB);
        if (avg !== null) {
          sum += avg;
          count += 1;
          if (avg >= 10) passCount += 1;
        }
      });

      subjectStatsMap[sName] = {
        avg: count > 0 ? (sum / count).toFixed(2) : '-',
        passPct: count > 0 ? Math.round((passCount / count) * 100) + '%' : '-'
      };
    });

    studentsWithMetrics.forEach((st) => {
      if (st.studentAvg !== null) {
        totalStudentAveragesSum += st.studentAvg;
        studentsWithAvgCount += 1;
      }
    });

    const computedClassAvg = studentsWithAvgCount > 0 
      ? (totalStudentAveragesSum / studentsWithAvgCount).toFixed(2) 
      : '-';

    return { subjectStats: subjectStatsMap, classAvg: computedClassAvg };
  }, [filteredStudents, subjectsList, studentsWithMetrics, seqA, seqB]);

  // Top 3 Overall Performers (Class Podium)
  const top3Students = useMemo(() => {
    return [...studentsWithMetrics]
      .filter((st) => st.totalCoef > 0 && st.status !== 'Pending' && st.studentAvg !== null)
      .sort((a, b) => b.studentAvg - a.studentAvg)
      .slice(0, 3);
  }, [studentsWithMetrics]);

  // A4 Landscape Class Council PDF Exporter (with explicit A4 & Trade title)
  const downloadExcelSheet = async () => {
    try {
      if (!studentsWithMetrics || studentsWithMetrics.length === 0) {
        alert('No data available in the current table to download.');
        return;
      }

      const { default: jsPDF } = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');

      const { seqA: expSeqA, seqB: expSeqB } = getSequenceFields(currentTerm);
      const seqShortA = expSeqA ? `S${expSeqA.replace(/[^0-9]/g, '') || '1'}` : 'S1';
      const seqShortB = expSeqB ? `S${expSeqB.replace(/[^0-9]/g, '') || '2'}` : 'S2';

      // Build Trade Title: exact trade name if selected, or ALL + active trades list if ALL selected
      let tradeHeaderLabel = currentTrade;
      if (!currentTrade || currentTrade === 'ALL') {
        const presentTrades = Array.from(
          new Set(
            studentsWithMetrics
              .map((st) => String(st.trades_series || '').trim())
              .filter(Boolean)
          )
        );
        const allTrades = presentTrades.length > 0 ? presentTrades : INDUSTRIAL_TRADE_SERIES;
        tradeHeaderLabel = `ALL TRADES (${allTrades.join(', ')})`;
      }

      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
      });

      const schoolName = (
        activeSchool?.name ||
        activeSchool?.school_name ||
        'TECHNICAL INDUSTRIAL MASTER MARK SHEET'
      ).toUpperCase();

      doc.setFontSize(10.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(6, 78, 59);
      doc.text(
        `${schoolName} — ${tradeHeaderLabel.toUpperCase()} (${(currentClassLevel || '').toUpperCase()}) CLASS COUNCIL SPREADSHEET (A4)`,
        10,
        9
      );

      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(
        `Class: ${currentClassLevel}  |  Trade: ${tradeHeaderLabel}  |  Term: ${currentTerm}  |  Academic Year: ${academicYear}  |  Format: A4 Landscape  |  Pass ≥ 10/20 (Blue) / Fail < 10/20 (Red)`,
        10,
        13.5
      );

      // 2-Tier Compact Header
      const topHeader = [
        { content: '#', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'Student Name', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
        { content: 'Matricule', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
        { content: 'Trade', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
      ];

      const subHeaderRow = [];

      subjectsList.forEach((sub) => {
        const sName = sub.subject_name || sub.subject_code || '';
        const coef = sub.coefficient || 1;
        const stackedTitle = sName
          .split(/\s+/)
          .map((w) => (w.length > 9 ? `${w.slice(0, 8)}.` : w))
          .join('\n');

        topHeader.push({
          content: `${stackedTitle}\n(C:${coef})`,
          colSpan: 2,
          styles: { halign: 'center', valign: 'bottom', fontSize: 5.3, cellPadding: 0.45 }
        });
        subHeaderRow.push({ content: seqShortA, styles: { halign: 'center', fontSize: 5.4, cellPadding: 0.35 } });
        subHeaderRow.push({ content: seqShortB, styles: { halign: 'center', fontSize: 5.4, cellPadding: 0.35 } });
      });

      topHeader.push(
        { content: 'Avg', rowSpan: 2, styles: { halign: 'center', valign: 'middle', fontSize: 6.2 } },
        { content: 'Rank', rowSpan: 2, styles: { halign: 'center', valign: 'middle', fontSize: 6.2 } },
        { content: 'Stat', rowSpan: 2, styles: { halign: 'center', valign: 'middle', fontSize: 6.2 } }
      );

      const expSubjectStats = {};
      subjectsList.forEach((sub) => {
        const sName = sub.subject_name || sub.subject_code;
        expSubjectStats[sName] = { total: 0, count: 0, passed: 0 };
      });

      let classTotalAvg = 0;
      let validStudentCount = 0;
      let passedStudentCount = 0;

      const bodyRows = studentsWithMetrics.map((st, idx) => {
        const row = [
          idx + 1,
          st.fullName || '',
          st.uniqueCode || '',
          st.trades_series || 'FOUNDATIONAL'
        ];

        if (st.numericAvg !== undefined && st.numericAvg !== null && !isNaN(st.numericAvg)) {
          classTotalAvg += parseFloat(st.numericAvg);
          validStudentCount++;
          if (st.numericAvg >= 10) passedStudentCount++;
        }

        subjectsList.forEach((sub) => {
          const sName = sub.subject_name || sub.subject_code;
          const mRecord = st.marks?.find((m) => m.subject_name === sName) || {};

          const rawA = expSeqA ? mRecord[expSeqA] : null;
          const rawB = expSeqB ? mRecord[expSeqB] : null;
          const vA = rawA !== undefined && rawA !== null && rawA !== '' ? Number(rawA) : '-';
          const vB = rawB !== undefined && rawB !== null && rawB !== '' ? Number(rawB) : '-';

          const subjAvg = calculateProRataSubjectMark(mRecord, expSeqA, expSeqB);
          if (subjAvg !== null && !isNaN(subjAvg)) {
            expSubjectStats[sName].total += subjAvg;
            expSubjectStats[sName].count += 1;
            if (subjAvg >= 10) expSubjectStats[sName].passed += 1;
          }

          row.push(vA, vB);
        });

        row.push(
          st.formattedAvg ?? '-',
          st.rank || '-',
          st.status === 'Passed' ? 'P' : st.status === 'Failed' ? 'F' : '-'
        );
        return row;
      });

      // Subject Average & % Passed rows
      const avgStatRow = [{ content: 'Subj Avg', colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } }];
      const passStatRow = [{ content: '% Pass ≥10', colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } }];

      subjectsList.forEach((sub) => {
        const sName = sub.subject_name || sub.subject_code;
        const stats = expSubjectStats[sName];
        const avgNum = stats && stats.count > 0 ? stats.total / stats.count : null;
        const passPct = stats && stats.count > 0 ? Math.round((stats.passed / stats.count) * 100) : null;

        avgStatRow.push({
          content: avgNum !== null ? avgNum.toFixed(1) : '-',
          colSpan: 2,
          styles: {
            halign: 'center',
            fontStyle: 'bold',
            textColor: avgNum === null ? [100, 116, 139] : avgNum >= 10 ? [29, 78, 216] : [220, 38, 38]
          }
        });

        passStatRow.push({
          content: passPct !== null ? `${passPct}%` : '-',
          colSpan: 2,
          styles: {
            halign: 'center',
            fontStyle: 'bold',
            textColor: passPct === null ? [100, 116, 139] : passPct >= 50 ? [4, 120, 87] : [220, 38, 38]
          }
        });
      });

      avgStatRow.push({ content: '-', styles: { halign: 'center' } }, { content: '-', styles: { halign: 'center' } }, { content: '-', styles: { halign: 'center' } });
      passStatRow.push({ content: '-', styles: { halign: 'center' } }, { content: '-', styles: { halign: 'center' } }, { content: '-', styles: { halign: 'center' } });

      const colCount = 4 + subjectsList.length * 2 + 3;
      const availableWidth = 277;
      const fixedLeftRight = 5 + 29 + 16 + 14 + 10 + 10 + 8;
      const subjectColWidth = subjectsList.length > 0
        ? Math.max(4.2, (availableWidth - fixedLeftRight) / (subjectsList.length * 2))
        : 7;

      const columnStyles = {
        0: { cellWidth: 5, halign: 'center' },
        1: { cellWidth: 29, halign: 'left' },
        2: { cellWidth: 16, halign: 'center' },
        3: { cellWidth: 14, halign: 'center' }
      };

      for (let i = 4; i < colCount - 3; i++) {
        columnStyles[i] = { cellWidth: subjectColWidth, halign: 'center' };
      }

      columnStyles[colCount - 3] = { cellWidth: 10, halign: 'center', fontStyle: 'bold' };
      columnStyles[colCount - 2] = { cellWidth: 10, halign: 'center', fontStyle: 'bold' };
      columnStyles[colCount - 1] = { cellWidth: 8, halign: 'center', fontStyle: 'bold' };

      autoTable(doc, {
        startY: 16,
        margin: { left: 10, right: 10, bottom: 8 },
        head: [topHeader, subHeaderRow],
        body: bodyRows,
        foot: [
          avgStatRow.map((c) => c),
          passStatRow.map((c) => c)
        ],
        theme: 'grid',
        columnStyles,
        styles: {
          fontSize: 5.6,
          cellPadding: 0.5,
          overflow: 'linebreak',
          lineColor: [148, 163, 184],
          lineWidth: 0.12
        },
        headStyles: {
          fillColor: [6, 78, 59],
          textColor: [255, 255, 255],
          fontStyle: 'bold'
        },
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontSize: 5.6,
          cellPadding: 0.55
        },
        didParseCell: (data) => {
          if (data.section === 'body') {
            const st = studentsWithMetrics[data.row.index];
            // Subject mark columns (Seq A & Seq B): Pass >= 10 in Blue, Fail < 10 in Red
            if (data.column.index >= 4 && data.column.index < colCount - 3) {
              const num = Number(data.cell.raw);
              if (!isNaN(num) && data.cell.raw !== '' && data.cell.raw !== '-') {
                data.cell.styles.textColor = num >= 10 ? [29, 78, 216] : [220, 38, 38];
                data.cell.styles.fontStyle = 'bold';
              }
            }
            // Student Avg column: Pass >= 10 in Blue, Fail < 10 in Red
            if (data.column.index === colCount - 3 && st?.numericAvg !== null && st?.numericAvg !== undefined && !isNaN(st.numericAvg)) {
              data.cell.styles.textColor = st.numericAvg >= 10 ? [29, 78, 216] : [220, 38, 38];
            }
            // Status column
            if (data.column.index === colCount - 1) {
              if (data.cell.raw === 'P') data.cell.styles.textColor = [4, 120, 87];
              else if (data.cell.raw === 'F') data.cell.styles.textColor = [220, 38, 38];
            }
          }
        }
      });

      // Adaptive Summary: < 10 students -> Best 2 & Last 2; >= 10 students -> Best 5 & Last 5
      const rankedValid = [...studentsWithMetrics]
        .filter((s) => s.numericAvg !== null && !isNaN(s.numericAvg))
        .sort((a, b) => b.numericAvg - a.numericAvg);

      const summaryLimit = rankedValid.length < 10 ? 2 : 5;
      const bestGroup = rankedValid.slice(0, summaryLimit);
      const lastGroup = rankedValid.length > 0 ? [...rankedValid].slice(-summaryLimit).reverse() : [];
      const overallPassRate = validStudentCount > 0 ? `${Math.round((passedStudentCount / validStudentCount) * 100)}%` : '-';

      const summaryRows = [];
      for (let i = 0; i < summaryLimit; i++) {
        const top = bestGroup[i];
        const low = lastGroup[i];
        summaryRows.push([
          top ? top.rank : '-',
          top ? top.fullName : '-',
          top ? top.formattedAvg : '-',
          low ? low.rank : '-',
          low ? low.fullName : '-',
          low ? low.formattedAvg : '-'
        ]);
      }

      const nextY = (doc.lastAutoTable?.finalY || 140) + 5;
      if (nextY > 168) doc.addPage('a4', 'landscape');
      const tableStartY = nextY > 168 ? 14 : nextY;

      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        `Class Avg: ${classAvg} / 20  |  Pass Rate: ${overallPassRate} (${passedStudentCount}/${validStudentCount} Passed)  |  Best ${summaryLimit} & Last ${summaryLimit}`,
        10,
        tableStartY - 1.5
      );

      autoTable(doc, {
        startY: tableStartY,
        margin: { left: 10, right: 10 },
        head: [
          [
            { content: `BEST ${summaryLimit} STUDENTS`, colSpan: 3, styles: { halign: 'center', fillColor: [6, 95, 70] } },
            { content: `LAST ${summaryLimit} STUDENTS (REMEDIAL)`, colSpan: 3, styles: { halign: 'center', fillColor: [153, 27, 27] } }
          ],
          ['Rank', 'Student Name', 'Avg', 'Rank', 'Student Name', 'Avg']
        ],
        body: summaryRows,
        theme: 'grid',
        styles: { fontSize: 7, cellPadding: 1.2 },
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], halign: 'center' },
        didParseCell: (data) => {
          if (data.section === 'body') {
            if (data.column.index <= 2) {
              data.cell.styles.textColor = [29, 78, 216];
              data.cell.styles.fontStyle = 'bold';
            } else if (data.column.index >= 3) {
              data.cell.styles.textColor = [220, 38, 38];
              data.cell.styles.fontStyle = 'bold';
            }
          }
        }
      });

      const safeTradeSlug = (currentTrade && currentTrade !== 'ALL' ? currentTrade : 'ALL_TRADES').replace(/[^a-zA-Z0-9]/g, '_');
      const safeClassSlug = (currentClassLevel || 'Class').replace(/[^a-zA-Z0-9]/g, '_');
      const safeTermSlug = (currentTerm || 'Term').replace(/[^a-zA-Z0-9]/g, '_');
      doc.save(`${safeTradeSlug}_${safeClassSlug}_${safeTermSlug}_ClassCouncil_A4.pdf`);
    } catch (error) {
      console.error('PDF export error:', error);
      alert(`Could not generate PDF: ${error.message}`);
    }
  };

  // Compute Top Student per Subject
  const subjectChampions = useMemo(() => {
    const champions = {};
    subjectsList.forEach((sub) => {
      const sName = sub.subject_name || sub.subject_code;
      let highestScore = -1;
      let topStudent = null;

      studentsWithMetrics.forEach((st) => {
        const mRecord = st.marks?.find((m) => m.subject_name === sName) || {};
        const score = calculateProRataSubjectMark(mRecord, seqA, seqB);
        if (score !== null && score > highestScore) {
          highestScore = score;
          topStudent = { name: st.fullName, score: score.toFixed(2) };
        }
      });

      if (topStudent) {
        champions[sName] = topStudent;
      }
    });
    return champions;
  }, [subjectsList, studentsWithMetrics, seqA, seqB]);

  // Compute 2 Lowest Performing Students in Class
  const lowestPerformers = useMemo(() => {
    return [...studentsWithMetrics]
      .filter((st) => st.totalCoef > 0 && st.status !== 'Pending' && st.studentAvg !== null)
      .sort((a, b) => a.studentAvg - b.studentAvg)
      .slice(0, 2);
  }, [studentsWithMetrics]);

  // Compute Overall Annual Champion across all 3 Terms
  const annualAnalytics = useMemo(() => {
    if (currentTerm !== 'Term 3') return null;

    const overallChampion = [...studentsWithMetrics]
      .filter((st) => st.totalCoef > 0 && st.status !== 'Pending' && st.studentAvg !== null)
      .sort((a, b) => b.studentAvg - a.studentAvg)[0] || null;

    return { overallChampion };
  }, [currentTerm, studentsWithMetrics]);

  return (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-50 w-screen h-[100dvh] bg-[#0B1120] text-white flex flex-col overflow-hidden'
          : 'w-full text-white flex flex-col space-y-2'
      }
    >
      {/* Flat Top Bar & Controls (Zero outer card wrapper or extra padding) */}
      <div className={`flex flex-col gap-2 ${isFullScreen ? 'p-2.5 bg-[#0F172A] border-b border-gray-800 shrink-0' : 'pb-1'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-lg font-bold text-[#10B981] leading-tight">
              Technical Industrial Master Mark Sheet
            </h2>
            <p className="text-[11px] text-gray-400">
              {currentClassLevel} • {currentTerm} • {academicYear}
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setIsFullScreen((prev) => !prev)}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/40 font-bold text-xs rounded-lg transition-colors shrink-0"
            >
              {isFullScreen ? '✕ Exit Full Screen' : '⛶ Full Screen'}
            </button>

            <button
              type="button"
              onClick={() => setShowMockModal(true)}
              className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg transition-colors shrink-0"
            >
              🏆 Mock
            </button>

            <button
              type="button"
              onClick={downloadExcelSheet}
              className="px-2.5 py-1.5 bg-[#10B981] hover:bg-emerald-500 text-slate-950 font-bold text-xs rounded-lg transition-colors shrink-0"
            >
              📊 Excel
            </button>
          </div>
        </div>

        {/* Compact Single-Row Filter Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <select
            value={currentClassLevel}
            onChange={(e) => setCurrentClassLevel(e.target.value)}
            className="w-full px-2 py-1.5 bg-gray-900 border border-gray-700 rounded-lg text-xs text-white focus:border-[#10B981] focus:outline-none"
          >
            {TECHNICAL_INDUSTRIAL_CATALOG.map((cls) => (
              <option key={cls} value={cls}>{cls}</option>
            ))}
          </select>

          <select
            value={currentTerm}
            onChange={(e) => setCurrentTerm(e.target.value)}
            className="w-full px-2 py-1.5 bg-gray-900 border border-gray-700 rounded-lg text-xs text-white focus:border-[#10B981] focus:outline-none"
          >
            <option value="Term 1">Term 1</option>
            <option value="Term 2">Term 2</option>
            <option value="Term 3">Term 3</option>
          </select>

          <select
            value={currentTrade}
            onChange={(e) => setCurrentTrade(e.target.value)}
            className="w-full px-2 py-1.5 bg-gray-900 border border-gray-700 rounded-lg text-xs text-white focus:border-[#10B981] focus:outline-none"
          >
            <option value="ALL">All Industrial Trades</option>
            {INDUSTRIAL_TRADE_SERIES.map((trade) => (
              <option key={trade} value={trade}>{trade}</option>
            ))}
          </select>

          <input
            type="text"
            placeholder="Search student..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-2 py-1.5 bg-gray-900 border border-gray-700 rounded-lg text-xs text-white focus:border-[#10B981] focus:outline-none"
          />
        </div>
      </div>

      {/* SINGLE FLAT UNIFIED MARK SHEET SURFACE (ZERO LAYERS, NO DUPLICATE TABLES) */}
      {isLoading && studentsData.length === 0 ? (
        <p className="text-gray-400 text-sm py-6 text-center">Loading Technical Industrial mark sheet records...</p>
      ) : (
        <div
          className={
            isFullScreen
              ? 'flex-1 w-full overflow-auto overscroll-contain bg-[#FDFBF7]'
              : 'w-full h-[calc(100dvh-165px)] min-h-[480px] overflow-auto overscroll-contain bg-[#FDFBF7] border-y sm:border border-[#064e3b]'
          }
        >
          <table className="w-full text-left border-collapse text-xs bg-[#FDFBF7] text-slate-900">
            <thead className="sticky top-0 bg-[#064e3b] text-[#FDFBF7] z-30 shadow-sm">
              <tr>
                <th className="p-2 border-r border-b border-[#FDFBF7]/20 w-[34px] text-center bg-[#064e3b] font-bold">
                  N°
                </th>
                <th className="p-2 border-r border-b border-[#FDFBF7]/20 min-w-[125px] max-w-[140px] sm:min-w-[180px] sm:max-w-none sticky left-0 bg-[#064e3b] text-[#FDFBF7] z-30 font-bold text-left shadow-[2px_0_4px_rgba(0,0,0,0.18)]">
                  Student Name
                </th>
                <th className="p-2 border-r border-b border-[#FDFBF7]/20 min-w-[95px] bg-[#064e3b] text-[#FDFBF7] font-bold text-center">
                  Matricule
                </th>
                <th className="p-2 border-r border-b border-[#FDFBF7]/20 min-w-[95px] bg-[#064e3b] text-emerald-200 font-bold text-center">
                  Trade
                </th>

                {subjectsList.map((sub, idx) => (
                  <th key={sub.id || sub.subject_name || `sub-${idx}`} className="p-2 border-r border-b border-[#FDFBF7]/20 text-center min-w-[104px] sm:min-w-[120px] bg-[#064e3b]">
                    <div className="font-bold text-white text-[11px] sm:text-xs leading-tight">
                      {sub.subject_name || sub.subject_code}
                    </div>
                    <div className="text-[9px] sm:text-[10px] text-emerald-200 font-medium">
                      Coef: {sub.coefficient || 1}
                    </div>
                  </th>
                ))}
                <th className="p-2 border-r border-b border-[#FDFBF7]/20 text-center min-w-[72px] bg-[#064e3b] text-amber-300 font-bold">
                  Coef
                </th>
                <th className="p-2 border-r border-b border-[#FDFBF7]/20 text-center min-w-[76px] bg-[#064e3b] text-emerald-200 font-bold">
                  Avg
                </th>
                <th className="p-2 border-r border-b border-[#FDFBF7]/20 text-center min-w-[64px] bg-[#064e3b] text-amber-200 font-bold">
                  Rank
                </th>
                <th className="p-2 border-b border-[#FDFBF7]/20 text-center min-w-[84px] bg-[#064e3b] text-slate-100 font-bold">
                  Status
                </th>
              </tr>
            </thead>

            <tbody>
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={8 + subjectsList.length} className="p-6 text-center text-slate-500 italic">
                    No Technical Industrial student records found for {currentClassLevel}.
                  </td>
                </tr>
              ) : (
                studentsWithMetrics.map((st, idx) => {
                  const isSelected = selectedRowIds.includes(st.id);
                  const rowBg = isSelected
                    ? 'bg-emerald-100/80 border-b border-[#064e3b]/40'
                    : 'border-b border-[#064e3b]/20 hover:bg-[#064e3b]/5';
                  const stickyCellBg = isSelected ? 'bg-emerald-100' : 'bg-[#FDFBF7]';

                  return (
                    <tr
                      key={st.id || idx}
                      onClick={(e) => handleRowClick(st.id, e)}
                      className={`cursor-pointer transition-colors duration-100 ${rowBg}`}
                    >
                      <td className="p-1.5 border border-[#064e3b]/30 text-center text-slate-600 font-mono text-[10px]">
                        {idx + 1}
                      </td>
                      <td className={`p-1.5 sm:p-2 border border-[#064e3b]/30 font-bold text-[#064e3b] sticky left-0 ${stickyCellBg} z-20 truncate max-w-[135px] sm:max-w-[200px] shadow-[2px_0_4px_rgba(0,0,0,0.06)]`}>
                        {st.fullName}
                      </td>
                      <td className="p-1.5 border border-[#064e3b]/30 text-slate-500 font-mono text-[10px] text-center">
                        {st.uniqueCode}
                      </td>
                      <td className="p-1.5 border border-[#064e3b]/30 text-[#064e3b] font-bold text-[10px] text-center">
                        {st.trades_series || 'FOUNDATIONAL'}
                      </td>

                      {subjectsList.map((sub, subIdx) => {
                        const sName = sub.subject_name || sub.subject_code;
                        const mRecord = st.marks?.find((m) => m.subject_name === sName) || {};

                        return (
                          <td key={sub.id || sName || `ind-cell-${subIdx}`} className="p-1 border border-[#064e3b]/30 text-center">
                            <div className="flex space-x-1 justify-center" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                max="20"
                                step="0.5"
                                placeholder={currentTerm === 'Term 1' ? 'S1' : currentTerm === 'Term 2' ? 'S3' : 'S5'}
                                value={mRecord[seqA] ?? ''}
                                onChange={(e) => handleMarkChange(st, sName, seqA, e.target.value)}
                                className="w-11 h-8 p-1 bg-[#FDFBF7] border border-[#064e3b]/60 rounded text-center text-[#064e3b] font-bold focus:ring-2 focus:ring-[#064e3b] focus:outline-none text-xs"
                              />
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                max="20"
                                step="0.5"
                                placeholder={currentTerm === 'Term 1' ? 'S2' : currentTerm === 'Term 2' ? 'S4' : 'S6'}
                                value={mRecord[seqB] ?? ''}
                                onChange={(e) => handleMarkChange(st, sName, seqB, e.target.value)}
                                className="w-11 h-8 p-1 bg-[#FDFBF7] border border-[#064e3b]/60 rounded text-center text-[#064e3b] font-bold focus:ring-2 focus:ring-[#064e3b] focus:outline-none text-xs"
                              />
                            </div>
                          </td>
                        );
                      })}
                      <td className="p-1.5 border border-[#064e3b]/30 text-center font-bold text-amber-800 bg-[#064e3b]/5">
                        {st.totalCoef}
                      </td>
                      <td className="p-1.5 border border-[#064e3b]/30 text-center font-black text-[#064e3b] bg-[#064e3b]/5 text-xs sm:text-sm">
                        {st.formattedAvg}
                      </td>
                      <td className="p-1.5 border border-[#064e3b]/30 text-center font-bold text-slate-700 bg-[#064e3b]/5">
                        {st.rank}
                      </td>
                      <td className="p-1.5 border border-[#064e3b]/30 text-center bg-[#064e3b]/5">
                        {st.status === 'Passed' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-700 text-white">
                            Passed
                          </span>
                        )}
                        {st.status === 'Failed' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-700 text-white">
                            Failed
                          </span>
                        )}
                        {st.status === 'Pending' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-400">
                            Pending
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            <tfoot className="bg-[#064e3b] font-bold text-[#FDFBF7] border-t-2 border-[#064e3b]">
              <tr>
                <td colSpan={4} className="p-2 border border-[#064e3b] text-right text-emerald-100 sticky left-0 bg-[#064e3b] z-20">
                  Subject Average
                </td>
                {subjectsList.map((sub, idx) => {
                  const sName = sub.subject_name || sub.subject_code;
                  return (
                    <td key={sub.id || sName || `foot-avg-${idx}`} className="p-2 border border-[#064e3b] text-center font-mono">
                      {subjectStats[sName]?.avg || '-'}
                    </td>
                  );
                })}
                <td colSpan={4} className="p-2 border border-[#064e3b] bg-[#043e2f]"></td>
              </tr>

              <tr>
                <td colSpan={4} className="p-2 border border-[#064e3b] text-right text-emerald-100 sticky left-0 bg-[#064e3b] z-20">
                  % Passed (&ge;10/20)
                </td>
                {subjectsList.map((sub, idx) => {
                  const sName = sub.subject_name || sub.subject_code;
                  return (
                    <td key={sub.id || sName || `foot-pass-${idx}`} className="p-2 border border-[#064e3b] text-center text-amber-300 font-mono">
                      {subjectStats[sName]?.passPct || '-'}
                    </td>
                  );
                })}
                <td colSpan={4} className="p-2 border border-[#064e3b] bg-[#043e2f]"></td>
              </tr>

              <tr className="bg-[#043e2f] text-white">
                <td colSpan={8 + subjectsList.length} className="p-2 border border-[#064e3b] text-center text-xs sm:text-sm font-black text-emerald-200 uppercase tracking-wide">
                  Overall Class Average: {classAvg} / 20
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Analytics Section (Hidden in Full-Screen Entry Mode) */}
      {!isFullScreen && (
        <>
          {/* Top 3 Overall Performers (Class Podium) */}
          <div className="mt-6 bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm sm:text-md font-bold text-[#10B981]">
                🥇 Top 3 Overall Performers (Class Podium)
              </h3>
              <span className="text-xs text-slate-400">Class Leaderboard</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {top3Students.length > 0 ? (
                top3Students.map((st, idx) => {
                  const rankLabels = ['1st Place', '2nd Place', '3rd Place'];
                  const rankColors = [
                    'text-amber-300 border-amber-500/40 bg-amber-500/10',
                    'text-slate-300 border-slate-500/40 bg-slate-500/10',
                    'text-amber-500 border-amber-700/40 bg-amber-700/10'
                  ];

                  return (
                    <div key={st.id || idx} className="bg-slate-800/60 border border-slate-700/60 rounded-lg p-3 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${rankColors[idx] || rankColors[2]}`}>
                          {rankLabels[idx] || `${idx + 1}th`}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">{st.uniqueCode}</span>
                      </div>
                      <div className="my-2">
                        <p className="text-sm font-bold text-white truncate">{st.fullName}</p>
                        <p className="text-xs text-emerald-400 font-medium">{st.trades_series || 'FOUNDATIONAL'}</p>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-slate-700/40">
                        <span className="text-xs text-slate-400">Average:</span>
                        <span className="text-sm font-black text-[#10B981]">{st.formattedAvg} / 20</span>
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="text-xs text-slate-500 italic col-span-3">No student marks available for leaderboard.</p>
              )}
            </div>
          </div>

          {/* Dedicated Class Analytics & Risk Warnings Container */}
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Subject Champions Grid */}
            <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm sm:text-md font-bold text-[#10B981]">
                  🏆 Term Subject Champions
                </h3>
                <span className="text-xs text-slate-400">Best Mark per Subject</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {subjectsList.map((sub, subIdx) => {
                  const sName = sub.subject_name || sub.subject_code;
                  const champ = subjectChampions[sName];
                  return (
                    <div key={sub.id ? `champ_${sub.id}_${subIdx}` : `champ_${sName}_${subIdx}`} className="bg-slate-800/60 border border-slate-700/60 rounded-lg p-2.5">
                      <span className="text-xs font-semibold text-slate-400 block truncate">{sName}</span>
                      {champ ? (
                        <div className="mt-1">
                          <p className="text-sm font-bold text-white truncate">{champ.name}</p>
                          <p className="text-xs font-semibold text-[#10B981] mt-0.5">{champ.score} / 20</p>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 mt-1">No marks yet</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Academic Risk Warnings */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm sm:text-md font-bold text-amber-400">
                  ⚠️ Academic Risk Warnings
                </h3>
                <span className="text-xs text-amber-500/80 font-medium">Lowest 2 Averages</span>
              </div>

              {lowestPerformers.length > 0 ? (
                <div className="space-y-2.5">
                  {lowestPerformers.map((st, i) => (
                    <div key={st.id || `risk_${i}`} className="bg-red-950/20 border border-red-900/40 rounded-lg p-2.5 flex items-center justify-between">
                      <div>
                        <p className="text-sm font-bold text-white">{st.fullName || st.name}</p>
                        <p className="text-xs text-slate-400 mt-0.5">Rank: <span className="text-amber-300 font-semibold">{st.rank}</span></p>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold text-red-400">{st.formattedAvg} / 20</span>
                        <span className="block text-[10px] text-red-500 font-semibold uppercase tracking-wider">Intervene</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic">No low-performing data available yet.</p>
              )}
            </div>

            {/* Term 3 Annual Summary & Sequential Progression View */}
            {currentTerm === 'Term 3' && (
              <div className="lg:col-span-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-indigo-800/50 rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-base font-bold text-indigo-300">
                      🎓 Annual Class Distinction & Progression (End of Year)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Overall performance & sequential trend across Sequence 1 to Sequence 6
                    </p>
                  </div>
                  <span className="px-3 py-1 bg-indigo-900/60 border border-indigo-500/40 text-indigo-300 text-xs font-semibold rounded-full">
                    Annual View
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* 1. Overall Annual Class Champion Card */}
                  <div className="bg-slate-900/80 border border-indigo-500/30 rounded-lg p-3 flex flex-col justify-between">
                    <div>
                      <span className="text-xs text-indigo-400 font-semibold uppercase tracking-wider">
                        Overall Annual Champion
                      </span>
                      <p className="text-base font-extrabold text-white mt-1.5">
                        {annualAnalytics?.overallChampion?.fullName || annualAnalytics?.overallChampion?.name || 'N/A'}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">Rank 1 • Full Year Cumulative</p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-slate-800/80 flex items-center justify-between">
                      <span className="text-xs text-slate-400">Annual Average:</span>
                      <span className="text-xl font-black text-[#10B981]">
                        {annualAnalytics?.overallChampion?.formattedAvg || '0.00'}/20
                      </span>
                    </div>
                  </div>

                  {/* 2. Sequential Progression Chart (Seq 1 - Seq 6) */}
                  <div className="md:col-span-2 bg-slate-900/80 border border-indigo-500/30 rounded-lg p-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs text-indigo-400 font-semibold uppercase tracking-wider">
                        Sequential Average Trajectory (Seq 1 - Seq 6)
                      </span>
                      <span className="text-[10px] text-slate-400 font-medium">--- Passing Target: 10/20</span>
                    </div>

                    <div className="h-28 w-full flex items-end justify-between gap-2 pt-3 px-2 relative">
                      <div className="absolute top-1/2 left-0 right-0 border-b border-dashed border-emerald-500/30 z-0"></div>

                      {['seq1_mark', 'seq2_mark', 'seq3_mark', 'seq4_mark', 'seq5_mark', 'seq6_mark'].map((seqKey, idx) => {
                        const label = `Seq ${idx + 1}`;
                        const totalSeqMarks = studentsWithMetrics.reduce((acc, st) => {
                          let sum = 0;
                          let cnt = 0;
                          (st.marks || []).forEach((m) => {
                            const val = parseFloat(m[seqKey]);
                            if (!isNaN(val)) {
                              sum += val;
                              cnt += 1;
                            }
                          });
                          return cnt > 0 ? acc + (sum / cnt) : acc;
                        }, 0);

                        const countSeqMarks = studentsWithMetrics.filter((st) =>
                          (st.marks || []).some((m) => !isNaN(parseFloat(m[seqKey])))
                        ).length;

                        const seqAvg = countSeqMarks > 0 ? totalSeqMarks / countSeqMarks : 0;
                        const displayAvg = seqAvg > 0 ? seqAvg.toFixed(1) : '-';
                        const heightPercent = seqAvg > 0 ? Math.min((seqAvg / 20) * 100, 100) : 0;

                        return (
                          <div key={label} className="flex-1 flex flex-col items-center gap-1 z-10 h-full justify-end">
                            <span className="text-[10px] font-bold text-[#10B981]">{displayAvg}</span>
                            <div className="w-full bg-slate-800/80 rounded-t h-16 flex items-end">
                              <div
                                style={{ height: heightPercent + '%' }}
                                className={
                                  'w-full rounded-t transition-all duration-500 ' +
                                  (seqAvg >= 10 ? 'bg-[#10B981]' : 'bg-amber-500')
                                }
                              ></div>
                            </div>
                            <span className="text-[10px] text-slate-400 font-medium">{label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Touch & Mobile Friendly PreMock / Mock Dashboard Overlay Modal */}
      {showMockModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
          <div className="relative w-full max-w-6xl h-[92vh] sm:h-[88vh] overflow-y-auto bg-slate-900 rounded-2xl border border-slate-700 shadow-2xl p-2 sm:p-6">
            <div className="sticky top-0 z-50 flex justify-end pb-2 bg-slate-900/90 backdrop-blur-sm">
              <button
                onClick={() => setShowMockModal(false)}
                className="text-slate-300 hover:text-white text-xs sm:text-sm font-bold bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700 shadow-md active:scale-95 transition"
              >
                ✕ Close Dashboard
              </button>
            </div>
            {mockComponent}
          </div>
        </div>
      )}
    </div>
  );
}