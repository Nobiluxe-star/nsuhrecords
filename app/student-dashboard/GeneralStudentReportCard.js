'use client';

import { supabase } from '../../lib/supabase';
import { getCurrentAcademicYear } from '../../lib/academicYear';
export const dynamic = 'force-dynamic';
import { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { GENERAL_LOWER_CLASSES } from '../admin-dashboard/page';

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

function getTermSequenceLabels(termNum) {
  const num = Number(termNum) || 1;
  if (num === 2) return { firstLabel: 'Seq 3', secondLabel: 'Seq 4', termNum: 2 };
  if (num === 3) return { firstLabel: 'Seq 5', secondLabel: 'Seq 6', termNum: 3 };
  return { firstLabel: 'Seq 1', secondLabel: 'Seq 2', termNum: 1 };
}

// Cameroon English Sub-system Grading System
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

// 9/20 (45%) and above passes for O/L rank coloring; 8/20 (40%, Grade E) and above passes for A/L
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

function computeRowTermScore(match, termNum) {
  if (!match) return { seq1: NaN, seq2: NaN, termScore: NaN };
  const { seq1, seq2 } = extractTermSequencesFromRow(match, termNum);
  const hasSeq1 = !isNaN(seq1);
  const hasSeq2 = !isNaN(seq2);

  let termScore = NaN;
  if (hasSeq1 && hasSeq2) {
    termScore = (seq1 + seq2) / 2;
  } else if (hasSeq1) {
    termScore = seq1;
  } else if (hasSeq2) {
    termScore = seq2;
  } else {
    termScore = parseValidMark(match.term_score ?? match.score ?? match.mark ?? match.marks);
  }

  return { seq1, seq2, termScore };
}

// ==============================================================================
// INDEXEDDB & BASE64 HELPERS FOR INSTANT LOADING + VECTOR PDF
// ==============================================================================
const openSingleReportDB = () => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      resolve(null);
      return;
    }
    const request = window.indexedDB.open('ClassLogsSingleReportsDB', 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('single_reports')) {
        db.createObjectStore('single_reports');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
};

const getSingleIDBCache = async (key) => {
  try {
    const db = await openSingleReportDB();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction('single_reports', 'readonly');
      const store = tx.objectStore('single_reports');
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
};

const setSingleIDBCache = async (key, val) => {
  try {
    const db = await openSingleReportDB();
    if (!db) return;
    const tx = db.transaction('single_reports', 'readwrite');
    const store = tx.objectStore('single_reports');
    store.put(val, key);
  } catch (e) {
    // Silent catch
  }
};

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

function GeneralEducationReportContent({
  overrideSchoolId,
  overrideStudentRowId,
  overrideStudentCode,
  student,
  schoolInfo
}) {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [activeTerm, setActiveTerm] = useState(1);
  const [subjects, setSubjects] = useState([]);
  const [marksMap, setMarksMap] = useState({});
  const [subjectRanksMap, setSubjectRanksMap] = useState({});
  const [schoolName, setSchoolName] = useState('');
  const [schoolRegion, setSchoolRegion] = useState('');
  const [schoolDivision, setSchoolDivision] = useState('');
  const [schoolAddress, setSchoolAddress] = useState('');
  const [academicYear, setAcademicYear] = useState('');
  const [schoolMotto, setSchoolMotto] = useState('');
  const [studentData, setStudentData] = useState(null);
  const [feesRecord, setFeesRecord] = useState(null);
  const [classAverage, setClassAverage] = useState(null);
  const [studentRank, setStudentRank] = useState(null);
  const [totalStudents, setTotalStudents] = useState(null);
  const [disciplineRecord, setDisciplineRecord] = useState(null);
  const [adminRemarks, setAdminRemarks] = useState(null);
  const [appDeveloper, setAppDeveloper] = useState('');
  const [schoolLogo, setSchoolLogo] = useState('');
  const [schoolPhone, setSchoolPhone] = useState('');
  const [schoolEmail, setSchoolEmail] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isExportingPDF, setIsExportingPDF] = useState(false);

  const { firstLabel: seqFirstLabel, secondLabel: seqSecondLabel, termNum: currentTermNum } = useMemo(
    () => getTermSequenceLabels(activeTerm),
    [activeTerm]
  );

  useEffect(() => {
    let isMounted = true;

    async function loadReportData() {
      const currentYearVal = getCurrentAcademicYear();
      setAcademicYear(currentYearVal);

      const schoolId =
        overrideSchoolId ||
        student?.school_id ||
        schoolInfo?.school_id ||
        schoolInfo?.id ||
        searchParams.get('school_id') ||
        (typeof window !== 'undefined'
          ? localStorage.getItem('active_school_id') || localStorage.getItem('school_id')
          : '');
      const studentRowId = overrideStudentRowId || student?.id || student?.row_id || searchParams.get('row_id');
      const studentCode =
        overrideStudentCode ||
        student?.unique_code ||
        student?.code ||
        student?.student_id ||
        student?.matricule ||
        searchParams.get('id') ||
        searchParams.get('unique_code') ||
        searchParams.get('code');
      const urlSchoolName = searchParams.get('school_name');

      const cacheKey = `single_ge_report_${schoolId || 'nosch'}_${studentRowId || studentCode || 'nost'}_T${activeTerm}`;

      // Instant Hydrate from Cache if available
      let hasCachedHydration = false;
      if (typeof window !== 'undefined') {
        let cachedRaw = null;
        try {
          cachedRaw = localStorage.getItem(cacheKey);
        } catch (e) {
          cachedRaw = null;
        }
        if (!cachedRaw) {
          cachedRaw = await getSingleIDBCache(cacheKey);
        }
        if (cachedRaw && isMounted) {
          try {
            const p = typeof cachedRaw === 'string' ? JSON.parse(cachedRaw) : cachedRaw;
            if (p.studentData) {
              setSchoolName(p.schoolName || '');
              setSchoolRegion(p.schoolRegion || '');
              setSchoolDivision(cleanDivisionLabel(p.schoolDivision || ''));
              setSchoolAddress(p.schoolAddress || '');
              setSchoolMotto(p.schoolMotto || '');
              setAppDeveloper(p.appDeveloper || '');
              setSchoolLogo(p.schoolLogo || '');
              setSchoolPhone(p.schoolPhone || '');
              setSchoolEmail(p.schoolEmail || '');
              setStudentData(p.studentData);
              setSubjects(p.subjects || []);
              setMarksMap(p.marksMap || {});
              setSubjectRanksMap(p.subjectRanksMap || {});
              setFeesRecord(p.feesRecord || null);
              setClassAverage(p.classAverage || null);
              setStudentRank(p.studentRank || null);
              setTotalStudents(p.totalStudents ?? null);
              setDisciplineRecord(p.disciplineRecord || null);
              setAdminRemarks(p.adminRemarks || null);
              setIsLoading(false);
              hasCachedHydration = true;
            }
          } catch (e) {
            // Ignore malformed cache
          }
        }
      }

      if (!hasCachedHydration && isMounted) {
        setIsLoading(true);
      }

      if (!schoolId && !urlSchoolName && !student) {
        if (isMounted) setIsLoading(false);
        return;
      }

      if (schoolId) {
        await supabase.rpc('set_active_school', { school_id: schoolId });
      }

      // =============================================================
      // PARALLEL BATCH 1: Fetch School Details & Student Profile Concurrently
      // =============================================================
      let schoolQuery = supabase.from('school_details').select('*');
      if (schoolId) {
        schoolQuery = schoolQuery.eq('school_id', schoolId);
      } else if (urlSchoolName) {
        schoolQuery = schoolQuery.ilike('name', urlSchoolName);
      }

      let profileQuery = null;
      if (studentRowId) {
        profileQuery = supabase.from('students').select('*').eq('id', studentRowId);
        if (schoolId) profileQuery = profileQuery.eq('school_id', schoolId);
      } else if (studentCode) {
        profileQuery = supabase
          .from('students')
          .select('*')
          .or(`unique_code.eq."${studentCode}",code.eq."${studentCode}",student_id.eq."${studentCode}"`);
        if (schoolId) profileQuery = profileQuery.eq('school_id', schoolId);
      }

      const [schoolRes, profileRes] = await Promise.all([
        schoolQuery.maybeSingle(),
        profileQuery ? profileQuery.maybeSingle() : Promise.resolve({ data: null })
      ]);

      if (!isMounted) return;

      const schoolData = schoolRes.data;
      const resolvedSchoolName = schoolData
        ? (schoolData.name || schoolData.institution_name || schoolData.school_name || urlSchoolName || '')
        : (urlSchoolName || '');
      const resolvedSchoolRegion = schoolData?.region || '';
      const resolvedSchoolDivision = cleanDivisionLabel(
        schoolData?.division || schoolData?.subdivision || schoolData?.school_division || ''
      );
      const resolvedSchoolAddress = schoolData?.address_location || schoolData?.address || schoolData?.location || '';
      const resolvedSchoolMotto = schoolData?.motto || schoolData?.school_motto || '';
      const resolvedAppDeveloper = schoolData?.app_developer_credit || '';
      const resolvedSchoolLogo = schoolData?.logo_url || schoolData?.logo || schoolData?.school_logo || schoolData?.badge_url || '';
      const resolvedSchoolPhone = schoolData?.contact_line || schoolData?.phone || '';
      const resolvedSchoolEmail = schoolData?.official_email || schoolData?.email || '';

      setSchoolName(resolvedSchoolName);
      setSchoolRegion(resolvedSchoolRegion);
      setSchoolDivision(resolvedSchoolDivision);
      setSchoolAddress(resolvedSchoolAddress);
      setSchoolMotto(resolvedSchoolMotto);
      setAppDeveloper(resolvedAppDeveloper);
      setSchoolLogo(resolvedSchoolLogo);
      setSchoolPhone(resolvedSchoolPhone);
      setSchoolEmail(resolvedSchoolEmail);

      const profile = profileRes.data || student;
      if (!profile) {
        setIsLoading(false);
        return;
      }

      const effectiveSchoolId = profile.school_id || schoolId;
      if (effectiveSchoolId && effectiveSchoolId !== schoolId) {
        await supabase.rpc('set_active_school', { school_id: effectiveSchoolId });
      }

      const activeClass = (profile.classLevel || profile.class_level || profile.class_name || profile.class || '').trim();
      const activeSeries = (profile.trades_series || profile.series || profile.trade || '—').trim();
      const activeStudentId = profile.id;
      const activeUniqueCode = profile.unique_code || profile.code || profile.student_id || studentCode || '';
      const detectedPhoto = profile.picture || profile.photo_url || profile.passport_photo || profile.avatar_url || profile.image_url || null;

      const builtStudentData = {
        ...profile,
        display_name: profile.fullName || profile.full_name || profile.name || `${profile.first_name || ''} ${profile.last_name || ''}`.trim(),
        display_class: activeClass,
        display_section: profile.section || profile.academic_section || profile.education_type || 'General Education',
        display_series: activeSeries,
        photo_url: detectedPhoto,
        matricule: activeUniqueCode
      };
      setStudentData(builtStudentData);

      const termString = `Term ${activeTerm}`;
      const termNumInt = Number(activeTerm) || 1;

      // =============================================================
      // PARALLEL BATCH 2: Concurrently Fetch Enrolment, Coeffs, Teachers, Marks, Fees, Attendance/Discipline & Remarks
      // =============================================================
      let cQuery = supabase.from('students').select('*');
      if (effectiveSchoolId) cQuery = cQuery.eq('school_id', effectiveSchoolId);

      let coeffQuery = supabase.from('class_coefficients').select('*');
      let teacherQuery = supabase.from('teachers').select('*');
      let marksQuery = supabase.from('marks').select('*');
      let feesQ = supabase.from('school_fees').select('*').or(`student_id.eq."${activeStudentId}",unique_code.eq."${activeUniqueCode}"`);
      let discQ = supabase.from('student_term_summaries').select('*').or(`student_id.eq."${activeStudentId}",unique_code.eq."${activeUniqueCode}"`).or(`term.eq."${termString}",term.eq."${activeTerm}"`);
      let remQ = supabase.from('principal_notices').select('*').or(`student_id.eq."${activeStudentId}",unique_code.eq."${activeUniqueCode}"`).or(`term.eq."${termString}",term.eq."${activeTerm}"`);

      let attQ = supabase.from('attendance').select('*');
      if (activeStudentId && activeUniqueCode) {
        attQ = attQ.or(`student_id.eq.${activeStudentId},unique_code.eq.${activeUniqueCode}`);
      } else if (activeUniqueCode) {
        attQ = attQ.eq('unique_code', activeUniqueCode);
      } else if (activeStudentId) {
        attQ = attQ.eq('student_id', activeStudentId);
      }

      if (effectiveSchoolId) {
        coeffQuery = coeffQuery.eq('school_id', effectiveSchoolId);
        teacherQuery = teacherQuery.eq('school_id', effectiveSchoolId);
        marksQuery = marksQuery.eq('school_id', effectiveSchoolId);
        feesQ = feesQ.eq('school_id', effectiveSchoolId);
        discQ = discQ.eq('school_id', effectiveSchoolId);
        remQ = remQ.eq('school_id', effectiveSchoolId);
        attQ = attQ.eq('school_id', effectiveSchoolId);
      }

      const [cStudentsRes, subRes, teachersRes, marksRes, feesRes, disciplineRes, remarksRes, attRes] = await Promise.all([
        cQuery,
        coeffQuery,
        teacherQuery,
        marksQuery,
        feesQ.maybeSingle(),
        discQ.maybeSingle(),
        remQ.maybeSingle(),
        attQ
      ]);

      if (!isMounted) return;

      // --- 1. Class Enrolment & Sixth Form Series Filtering ---
      const activeClassClean = normalizeClass(activeClass);
      const isLowerClass = activeClassClean
        ? GENERAL_LOWER_CLASSES.some(c => normalizeClass(c) === activeClassClean || activeClassClean.includes(normalizeClass(c)))
        : true;
      const isSixthFormClass = activeClassClean
        ? (!isLowerClass || activeClassClean.includes('sixth') || activeClassClean.includes('lower 6') || activeClassClean.includes('upper 6') || activeClassClean.includes('l6') || activeClassClean.includes('u6'))
        : false;

      let classStudents = [];
      if (Array.isArray(cStudentsRes.data)) {
        classStudents = cStudentsRes.data.filter(s => {
          const sClass = normalizeClass(s.classLevel || s.class_level || s.class_name || s.class || '');
          const sSeries = (s.trades_series || s.series || s.trade || '').trim().toLowerCase();

          const matchesClass = sClass === activeClassClean || sClass.includes(activeClassClean) || activeClassClean.includes(sClass);
          if (!matchesClass) return false;

          if (isSixthFormClass && activeSeries !== '—' && activeSeries !== 'N/A' && activeSeries !== '') {
            return sSeries === activeSeries.toLowerCase();
          }

          return true;
        });
        setTotalStudents(classStudents.length);
      }

      // --- 2. Process Coefficients & Class-Aware Teachers ---
      let loadedSubjects = [];
      const allCoefficientsRows = subRes.data || [];
      const teachersData = teachersRes.data || [];
      const targetSeriesLower = activeSeries !== '—' && activeSeries !== 'N/A' ? activeSeries.toLowerCase().trim() : null;

      const getTeacherForSubject = (subjectName) => {
        if (!subjectName) return '—';
        const cleanSub = subjectName.toLowerCase().trim();

        const match = teachersData.find((t) => {
          const schedules = t.schedules || t.schedule || t.timetable || {};
          for (const [key, slots] of Object.entries(schedules)) {
            const keySub = key.toLowerCase().trim();
            if (keySub === cleanSub || cleanSub.includes(keySub) || keySub.includes(cleanSub)) {
              if (Array.isArray(slots)) {
                const hasMatchingClassSlot = slots.some((slot) => {
                  const slotClass = normalizeClass(slot.className || slot.classLevel || slot.class || slot.class_name || '');
                  const slotSeries = String(slot.series || slot.trades_series || slot.option || '').toLowerCase().trim();
                  const classMatch = slotClass && (slotClass === activeClassClean || slotClass.includes(activeClassClean) || activeClassClean.includes(slotClass));
                  if (!classMatch) return false;
                  if (targetSeriesLower && slotSeries && slotSeries !== targetSeriesLower) return false;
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
              const classMatch = itemClass && (itemClass === activeClassClean || itemClass.includes(activeClassClean) || activeClassClean.includes(itemClass));
              if (!subMatch || !classMatch) return false;
              if (targetSeriesLower && itemSeries && itemSeries !== targetSeriesLower) return false;
              return true;
            });
            if (hasValidAssignment) return true;
          }

          const tClass = normalizeClass(t.classLevel || t.class_level || t.class_name || t.class || '');
          const matchesClass = !tClass || tClass === activeClassClean;
          if (!matchesClass) return false;

          const rawSubs = t.subjects || t.subject || [];
          if (Array.isArray(rawSubs)) {
            return rawSubs.some((s) => typeof s === 'string' && s.toLowerCase().trim() === cleanSub);
          }
          if (typeof rawSubs === 'string') {
            return rawSubs.toLowerCase().trim() === cleanSub;
          }
          return false;
        });

        return match ? (match.name || match.fullName || match.full_name || '—') : '—';
      };

      const matchedCoeffRow =
        allCoefficientsRows.find((row) => {
          const rowClass = normalizeClass(row.classLevel || row.class_level || row.class_name || row.class || '');
          const rowSeries = String(row.series || row.trades_series || row.option || '').trim().toLowerCase();
          const classOk = rowClass === activeClassClean || rowClass.includes(activeClassClean);
          if (!classOk) return false;
          if (targetSeriesLower && rowSeries) return rowSeries === targetSeriesLower;
          return true;
        }) ||
        allCoefficientsRows.find((row) => {
          const rowClass = normalizeClass(row.classLevel || row.class_level || row.class_name || row.class || '');
          return rowClass === activeClassClean || rowClass.includes(activeClassClean);
        });

      if (matchedCoeffRow) {
        let rawSubs = matchedCoeffRow.subject_coefficients;
        if (typeof rawSubs === 'string') {
          try { rawSubs = JSON.parse(rawSubs); } catch (e) { rawSubs = null; }
        }

        if (Array.isArray(rawSubs) && rawSubs.length > 0) {
          rawSubs.forEach((item, idx) => {
            const sName = item.name || item.subject_name || item.subject_code || `Subject ${idx + 1}`;
            const coefVal = Number(item.coefficient || item.coeff || item.coef || item.weight || 1);
            const instructorName = item.instructor || item.teacher_name || getTeacherForSubject(sName);

            loadedSubjects.push({
              id: item.id || `${sName}-${coefVal}-${idx}`,
              subject_name: sName,
              coefficient: coefVal,
              instructor: instructorName
            });
          });
        }
      }
      setSubjects(loadedSubjects);

      // --- 3. Process Marks (seq1_mark..seq6_mark) & Tie-Aware Subject Ranks ---
      const rawMarks = marksRes.data || [];
      const classMarksList = rawMarks.filter((m) => {
        if (m.term === undefined || m.term === null || String(m.term).trim() === '') return true;
        const mTerm = String(m.term).replace(/[^0-9]/g, '');
        return mTerm === String(termNumInt);
      });

      const scoreLookup = {};
      const rankLookup = {};

      const currentStudentMarks = classMarksList.filter(
        (m) =>
          (activeStudentId && String(m.student_id) === String(activeStudentId)) ||
          (activeUniqueCode && (m.unique_code === activeUniqueCode || m.code === activeUniqueCode))
      );

      currentStudentMarks.forEach((m) => {
        const key = (m.subject_name || m.subject_code || '').toLowerCase().trim();
        const { seq1, seq2, termScore } = computeRowTermScore(m, termNumInt);
        if (!isNaN(termScore) || !isNaN(seq1) || !isNaN(seq2)) {
          scoreLookup[key] = {
            seq1: !isNaN(seq1) ? seq1 : null,
            seq2: !isNaN(seq2) ? seq2 : null,
            termScore: !isNaN(termScore) ? termScore : null
          };
        }
        if (m.subject_rank || m.rank) {
          rankLookup[key] = m.subject_rank || m.rank;
        }
      });

      const classStudentIds = new Set(classStudents.map((s) => String(s.id)));
      const classStudentCodes = new Set(
        classStudents.map((s) => s.unique_code || s.code || s.student_id).filter(Boolean)
      );

      loadedSubjects.forEach((sub) => {
        const subKey = sub.subject_name.toLowerCase().trim();
        if (!rankLookup[subKey]) {
          const subScores = classMarksList
            .filter((m) => {
              const mSub = (m.subject_name || m.subject_code || '').toLowerCase().trim();
              if (mSub !== subKey) return false;
              if (classStudents.length === 0) return true;
              return (
                (m.student_id && classStudentIds.has(String(m.student_id))) ||
                (m.unique_code && classStudentCodes.has(m.unique_code)) ||
                (m.code && classStudentCodes.has(m.code))
              );
            })
            .map((m) => computeRowTermScore(m, termNumInt).termScore)
            .filter((s) => !isNaN(s));

          const currentScore = scoreLookup[subKey]?.termScore;
          if (currentScore !== null && currentScore !== undefined && !isNaN(currentScore) && subScores.length > 0) {
            const strictlyHigherCount = subScores.filter((s) => Number(s.toFixed(2)) > Number(currentScore.toFixed(2))).length;
            rankLookup[subKey] = strictlyHigherCount + 1;
          }
        }
      });

      setMarksMap(scoreLookup);
      setSubjectRanksMap(rankLookup);

      // --- 4. Compute Tie-Aware Overall Student Rank & Class Average ---
      let computedRank = null;
      let computedClassAvg = null;

      if (classStudents.length > 0 && loadedSubjects.length > 0) {
        const studentAverages = [];

        classStudents.forEach((st) => {
          let sPts = 0;
          let sCoef = 0;
          let sHasMarks = false;

          const stMarks = classMarksList.filter(
            (m) =>
              (st.id && String(m.student_id) === String(st.id)) ||
              (st.unique_code && (m.unique_code === st.unique_code || m.code === st.unique_code))
          );

          loadedSubjects.forEach((sub) => {
            const subKey = sub.subject_name.toLowerCase().trim();
            const coef = sub.coefficient;
            const match = stMarks.find((m) => (m.subject_name || m.subject_code || '').toLowerCase().trim() === subKey);
            const val = match ? computeRowTermScore(match, termNumInt).termScore : NaN;

            if (!isNaN(val)) {
              sHasMarks = true;
              sPts += val * coef;
              sCoef += coef;
            }
          });

          if (sHasMarks && sCoef > 0) {
            const avg = sPts / sCoef;
            studentAverages.push({
              id: st.id,
              unique_code: st.unique_code || st.code || st.student_id,
              avg: Number(avg.toFixed(2))
            });
          }
        });

        if (studentAverages.length > 0) {
          const totalAvgSum = studentAverages.reduce((sum, item) => sum + item.avg, 0);
          computedClassAvg = (totalAvgSum / studentAverages.length).toFixed(2);

          studentAverages.sort((a, b) => b.avg - a.avg);
          studentAverages.forEach((item, idx) => {
            if (idx === 0) {
              item.rank = 1;
            } else if (item.avg === studentAverages[idx - 1].avg) {
              item.rank = studentAverages[idx - 1].rank;
            } else {
              item.rank = idx + 1;
            }
          });

          const myEntry = studentAverages.find(
            (item) =>
              (activeStudentId && String(item.id) === String(activeStudentId)) ||
              (activeUniqueCode && item.unique_code === activeUniqueCode)
          );

          if (myEntry) {
            computedRank = myEntry.rank;
          }
        }
      }

      if (disciplineRes.data) {
        if (disciplineRes.data.class_rank || disciplineRes.data.rank) {
          computedRank = disciplineRes.data.class_rank || disciplineRes.data.rank;
        }
        if (disciplineRes.data.class_average || disciplineRes.data.class_avg) {
          computedClassAvg = disciplineRes.data.class_average || disciplineRes.data.class_avg;
        }
      }

      setStudentRank(computedRank);
      setClassAverage(computedClassAvg);

      // --- 5. Set Fees, Discipline & Remarks Records ---
      setFeesRecord(feesRes.data || null);

      let liveAbsences = 0;
      let liveTardiness = 0;

      if (Array.isArray(attRes.data) && attRes.data.length > 0) {
        attRes.data.forEach((rec) => {
          const st = String(rec.status || '').toLowerCase().trim();
          if (st === 'absent' || st === 'unjustified') liveAbsences += 1;
          if (st === 'late' || st === 'tardy' || st === 'tardiness') liveTardiness += 1;
        });
      }

      const mergedDiscipline = {
        absences: liveAbsences > 0 ? liveAbsences : (disciplineRes.data?.absences || 0),
        latecomings: liveTardiness > 0 ? liveTardiness : (disciplineRes.data?.latecomings || disciplineRes.data?.tardiness || 0),
        remarks: disciplineRes.data?.remarks || null,
        punishments: disciplineRes.data?.punishments || null
      };

      setDisciplineRecord(mergedDiscipline);
      setAdminRemarks(remarksRes.data || null);
      setIsLoading(false);

      // Persist snapshot to IndexedDB & LocalStorage for instant subsequent renders
      if (typeof window !== 'undefined') {
        const cachePayload = {
          schoolName: resolvedSchoolName,
          schoolRegion: resolvedSchoolRegion,
          schoolDivision: resolvedSchoolDivision,
          schoolAddress: resolvedSchoolAddress,
          schoolMotto: resolvedSchoolMotto,
          appDeveloper: resolvedAppDeveloper,
          schoolLogo: resolvedSchoolLogo,
          schoolPhone: resolvedSchoolPhone,
          schoolEmail: resolvedSchoolEmail,
          studentData: builtStudentData,
          subjects: loadedSubjects,
          marksMap: scoreLookup,
          subjectRanksMap: rankLookup,
          feesRecord: feesRes.data || null,
          classAverage: computedClassAvg,
          studentRank: computedRank,
          totalStudents: classStudents.length,
          disciplineRecord: mergedDiscipline,
          adminRemarks: remarksRes.data || null
        };
        setSingleIDBCache(cacheKey, cachePayload);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(cachePayload));
        } catch (e) {
          // Safe fallback if localStorage quota is full
        }
      }
    }

    loadReportData();
    return () => {
      isMounted = false;
    };
  }, [activeTerm, searchParams, overrideSchoolId, overrideStudentRowId, overrideStudentCode, student, schoolInfo]);

  const handleShare = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      alert('Report link copied to clipboard!');
    }
  };

  const activeClassName = (studentData?.display_class || '').toLowerCase().trim();
  const isLowerClass = activeClassName
    ? GENERAL_LOWER_CLASSES.some(c => c.toLowerCase().trim() === activeClassName || activeClassName.includes(c.toLowerCase().trim()))
    : true;
  const isSixthForm = activeClassName
    ? (!isLowerClass || activeClassName.includes('sixth') || activeClassName.includes('lower 6') || activeClassName.includes('upper 6') || activeClassName.includes('l6') || activeClassName.includes('u6'))
    : false;

  let totalPoints = 0;
  let totalCoef = 0;
  let hasAnyMarks = false;

  subjects.forEach((sub) => {
    const subKey = (sub.subject_name || sub.name || '').toLowerCase().trim();
    const entry = marksMap[subKey];
    const score = entry?.termScore;
    const coef = Number(sub.coefficient || sub.coef || 1);

    if (score !== undefined && score !== null && score !== '' && !isNaN(Number(score))) {
      hasAnyMarks = true;
      totalPoints += Number(score) * coef;
      totalCoef += coef;
    }
  });

  const termAverage = totalCoef > 0 && hasAnyMarks ? (totalPoints / totalCoef).toFixed(2) : null;
  const termStatus = termAverage !== null ? (Number(termAverage) >= 10 ? 'Passed' : 'Failed') : null;
  const overallRankIsPass = termAverage !== null ? isPassingRankScore(Number(termAverage), isSixthForm) : null;

  const paidAmount = Number(feesRecord?.amount_paid || feesRecord?.fees_paid || 0);
  const balanceAmount = Number(feesRecord?.balance || feesRecord?.fee_balance || 0);

  const displayPaid = paidAmount > 0 ? `${paidAmount.toLocaleString()} FCFA` : '—';
  const displayBalance = paidAmount > 0 ? `${balanceAmount.toLocaleString()} FCFA` : '—';

  // ==============================================================================
  // DIRECT VECTOR PDF DOWNLOAD (MATCHES BULK REPORT CARD PRECISION)
  // ==============================================================================
  const handleDownloadPDF = useCallback(async () => {
    if (!studentData) return;

    try {
      setIsExportingPDF(true);
      const { default: jsPDF } = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const base64Logo = schoolLogo ? await getBase64ImageFromUrl(schoolLogo) : null;
      const schoolTitle = String(schoolName || '').trim().toUpperCase();
      const regionText = schoolRegion
        ? `REGIONAL DELEGATION FOR SECONDARY EDUCATION FOR THE ${schoolRegion.trim().toUpperCase()}`
        : '';
      const cleanedDiv = cleanDivisionLabel(schoolDivision);
      const divisionText = cleanedDiv
        ? `DIVISIONAL DELEGATION FOR ${cleanedDiv.toUpperCase()}`
        : '';

      const contactParts = [];
      if (schoolPhone) contactParts.push(`Tel: ${schoolPhone}`);
      if (schoolEmail) contactParts.push(`Email: ${schoolEmail}`);
      if (schoolAddress) contactParts.push(`Location: ${schoolAddress}`);
      const contactLineText = contactParts.join('  |  ');
      const mottoText = schoolMotto ? `Motto: "${schoolMotto}"` : '';

      const headerBoxHeight = divisionText ? 29 : 26;
      pdf.setDrawColor(203, 213, 225);
      pdf.setFillColor(248, 250, 252);
      pdf.roundedRect(10, 8, 190, headerBoxHeight, 3, 3, 'FD');

      if (base64Logo) {
        try {
          pdf.addImage(base64Logo, 'PNG', 13, 10, 20, headerBoxHeight - 4);
        } catch (e) {
          // Ignore image embed failure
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
      pdf.text(`Academic Year: ${academicYear}`, 105, 18.5, { align: 'center' });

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

      // Large Blue Academic Performance Record Banner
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
            { content: `Student Name: ${studentData.display_name || '—'}`, styles: { fontStyle: 'bold' } },
            { content: `Class: ${studentData.display_class || '—'}` },
            { content: `Section: ${studentData.display_section || 'General Education'}` },
            { content: `Series: ${studentData.display_series || '—'}` }
          ],
          [
            { content: `Matricule: ${studentData.matricule || '—'}`, styles: { textColor: [30, 58, 138], fontStyle: 'bold' } },
            { content: `Enrolment: ${totalStudents !== null ? `${totalStudents} Students` : '—'}` },
            { content: `Fees Paid: ${displayPaid}`, styles: { textColor: [4, 120, 87], fontStyle: 'bold' } },
            { content: `Fee Balance: ${displayBalance}`, styles: { textColor: [220, 38, 38], fontStyle: 'bold' } }
          ]
        ],
        theme: 'plain',
        styles: { fontSize: 8, cellPadding: 2 },
        tableLineColor: [203, 213, 225],
        tableLineWidth: 0.2
      });

      const tableData = subjects.map((sub) => {
        const subName = sub.subject_name || sub.name;
        const subKey = subName.toLowerCase().trim();
        const entry = marksMap[subKey] || {};
        const seq1 = entry.seq1;
        const seq2 = entry.seq2;
        const score = entry.termScore;
        const coef = Number(sub.coefficient || sub.coef || 1);

        const isSeq1Valid = seq1 !== null && seq1 !== undefined && !isNaN(Number(seq1));
        const isSeq2Valid = seq2 !== null && seq2 !== undefined && !isNaN(Number(seq2));
        const isScoreValid = score !== null && score !== undefined && !isNaN(Number(score));

        const totalScoreVal = isScoreValid ? (Number(score) * coef).toFixed(1) : '—';
        const maxPossible = coef * 20;
        const calculatedGrade = isScoreValid ? calculateGrade(Number(score), isSixthForm) : '—';
        const rawRank = subjectRanksMap[subKey];

        return [
          subName,
          coef,
          isSeq1Valid ? Number(seq1) : '—',
          isSeq2Valid ? Number(seq2) : '—',
          isScoreValid ? Number(score) : '—',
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
        bodyStyles: { fontSize: 7.5, cellPadding: 1.5 },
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

      // Summary Bar with STUDENT RANK
      const summaryY = pdf.lastAutoTable.finalY + 3;
      pdf.setFillColor(30, 58, 138);
      pdf.roundedRect(10, summaryY, 190, 9.5, 2, 2, 'F');

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(191, 219, 254);

      pdf.text('TOTAL POINTS', 25, summaryY + 3, { align: 'center' });
      pdf.text('TERM AVERAGE', 63, summaryY + 3, { align: 'center' });
      pdf.text('STUDENT RANK', 101, summaryY + 3, { align: 'center' });
      pdf.text('CLASS AVG', 139, summaryY + 3, { align: 'center' });
      pdf.text('STATUS', 177, summaryY + 3, { align: 'center' });

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(255, 255, 255);
      pdf.text(hasAnyMarks ? `${totalPoints.toFixed(1)} / ${totalCoef * 20}` : '—', 25, summaryY + 7.5, { align: 'center' });

      pdf.setTextColor(252, 211, 77);
      pdf.text(termAverage ? `${termAverage} / 20` : '—', 63, summaryY + 7.5, { align: 'center' });

      // Overall Student Rank Color: Light Blue for Pass (>=9 O/L, >=8 A/L), Red for Fail
      if (studentRank && overallRankIsPass === true) {
        pdf.setTextColor(147, 197, 253);
      } else if (studentRank && overallRankIsPass === false) {
        pdf.setTextColor(248, 113, 113);
      } else {
        pdf.setTextColor(255, 255, 255);
      }
      pdf.text(studentRank ? getOrdinalSuffix(studentRank) : '—', 101, summaryY + 7.5, { align: 'center' });

      pdf.setTextColor(255, 255, 255);
      pdf.text(classAverage ? `${classAverage} / 20` : '—', 139, summaryY + 7.5, { align: 'center' });

      if (termStatus === 'Passed') pdf.setTextColor(52, 211, 153);
      else if (termStatus === 'Failed') pdf.setTextColor(248, 113, 113);
      else pdf.setTextColor(226, 232, 240);
      pdf.text(termStatus || '—', 177, summaryY + 7.5, { align: 'center' });

      // Discipline & Remarks
      const discY = summaryY + 11.5;
      autoTable(pdf, {
        startY: discY,
        margin: { left: 10, right: 10 },
        body: [
          [
            {
              content: `DISCIPLINE & CONDUCT\nUnjustified Absences: ${disciplineRecord?.absences ?? 0} hrs\nTardiness: ${disciplineRecord?.latecomings || disciplineRecord?.tardiness || 0} times\nRemark: ${disciplineRecord?.remarks || disciplineRecord?.punishments ? `"${disciplineRecord.remarks || disciplineRecord.punishments}"` : 'Conduct Satisfactory.'}`,
              styles: { cellWidth: 93 }
            },
            {
              content: `PRINCIPAL REMARKS\n${adminRemarks?.remark_text || adminRemarks?.notice_text ? `"${adminRemarks.remark_text || adminRemarks.notice_text}"` : ''}`,
              styles: { cellWidth: 93 }
            }
          ]
        ],
        theme: 'grid',
        styles: { fontSize: 7, cellPadding: 2 },
        tableLineColor: [203, 213, 225],
        tableLineWidth: 0.2
      });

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

      const cleanName = (studentData.display_name || 'Student').replace(/[^a-zA-Z0-9]/g, '_');
      pdf.save(`${cleanName}_Term_${activeTerm}_Report_Card.pdf`);
    } catch (err) {
      console.error('Vector PDF Error:', err);
      alert('Could not export PDF directly.');
    } finally {
      setIsExportingPDF(false);
    }
  }, [
    studentData,
    schoolLogo,
    schoolName,
    schoolRegion,
    schoolDivision,
    schoolPhone,
    schoolEmail,
    schoolAddress,
    schoolMotto,
    academicYear,
    currentTermNum,
    totalStudents,
    displayPaid,
    displayBalance,
    subjects,
    marksMap,
    isSixthForm,
    subjectRanksMap,
    seqFirstLabel,
    seqSecondLabel,
    hasAnyMarks,
    totalPoints,
    totalCoef,
    termAverage,
    studentRank,
    overallRankIsPass,
    classAverage,
    termStatus,
    disciplineRecord,
    adminRemarks,
    activeTerm
  ]);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 p-2 sm:p-6 print:p-0 print:bg-white">
      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 6mm 8mm;
          }
          body {
            background: white !important;
            padding: 0 !important;
          }
          .no-print {
            display: none !important;
          }
          .print-container {
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
            max-width: 100% !important;
            page-break-after: always !important;
            break-after: page !important;
          }
          .print-compact-table td, .print-compact-table th {
            padding-top: 3px !important;
            padding-bottom: 3px !important;
            font-size: 10px !important;
          }
        }
      `}</style>

      <div className="max-w-4xl mx-auto space-y-4 print:space-y-0 print-container">
        <div className="flex justify-between items-center no-print flex-wrap gap-2">
          <button onClick={() => router.push('/')} className="text-xs font-semibold text-blue-600 hover:underline">&larr; Back to Portal Login</button>
          <div className="flex space-x-2">
            <button
              type="button"
              disabled={isExportingPDF || isLoading || !studentData}
              onClick={handleDownloadPDF}
              className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-500 transition shadow disabled:opacity-50"
            >
              {isExportingPDF ? 'Generating PDF...' : 'Download Vector PDF'}
            </button>
            <button onClick={() => window.print()} className="px-4 py-2 bg-slate-800 text-white rounded-xl text-xs font-bold hover:bg-slate-700 transition shadow">Print Report Card</button>
            <button onClick={handleShare} className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-500 transition shadow-md shadow-blue-600/20">Share Link</button>
          </div>
        </div>

        <div className="bg-white border border-slate-300 rounded-3xl p-3 sm:p-8 shadow-xl space-y-4 print:space-y-3 print:rounded-none">
          <div className="border border-slate-300 bg-blue-50/20 rounded-2xl p-2 sm:p-3 shadow-sm flex flex-col sm:flex-row items-center gap-3 sm:gap-4">
            <div className="w-20 h-20 sm:w-24 sm:h-24 border-2 border-blue-900/20 rounded-xl bg-white flex items-center justify-center shrink-0 overflow-hidden p-1 shadow-sm">
              {schoolLogo ? <img src={schoolLogo} alt="School Logo" className="w-full h-full object-contain" /> : <span className="text-[9px] font-bold text-slate-400 text-center uppercase">LOGO</span>}
            </div>
            <div className="flex-1 w-full border border-slate-300 rounded-xl bg-white divide-y divide-slate-200 text-center">
              {/* Line 1: School Name & Single Source of Truth Academic Year */}
              <div className="p-1.5">
                <h1 className="text-base sm:text-xl font-black text-blue-800 uppercase tracking-tight break-words">{schoolName || 'COLLEGE NAME'}</h1>
                <p className="text-[10px] sm:text-xs font-semibold text-blue-600">Academic Year: {academicYear}</p>
              </div>
              {/* Line 2: Regional & Divisional Delegation Title */}
              <div className="p-1 bg-blue-50/50">
                <p className="text-[9px] sm:text-xs font-black text-blue-900 uppercase tracking-tight">
                  REGIONAL DELEGATION FOR SECONDARY EDUCATION
                  {schoolRegion && ` FOR THE ${schoolRegion.toUpperCase()}`}
                </p>
                {schoolDivision && (
                  <p className="text-[9px] sm:text-xs font-black text-blue-900 uppercase tracking-tight mt-0.5">
                    DIVISIONAL DELEGATION FOR {cleanDivisionLabel(schoolDivision).toUpperCase()}
                  </p>
                )}
              </div>

              {/* Line 3: Contact Metadata */}
              <div className="p-1 flex justify-center items-center gap-x-2 sm:gap-x-4 text-[9px] sm:text-xs font-bold text-blue-900 flex-wrap">
                <span>Tel: {schoolPhone || '—'}</span>
                <span>Email: {schoolEmail || '—'}</span>
                {schoolAddress && <span>Location: {schoolAddress}</span>}
              </div>
            </div>
          </div>

          {schoolMotto && (
            <div className="p-2 bg-blue-50/40 border border-blue-200 rounded-xl text-center">
              <p className="text-sm sm:text-base font-serif italic font-bold text-blue-900">Motto: "{schoolMotto}"</p>
            </div>
          )}

          <div className="p-2.5 bg-blue-100/60 border border-blue-200 rounded-xl text-center shadow-sm">
            <h2 className="text-sm sm:text-lg font-serif font-black text-blue-900 tracking-wider uppercase">
              ACADEMIC PERFORMANCE RECORD — {getOrdinalTermWord(activeTerm).toUpperCase()}
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-slate-200 border border-slate-300 flex items-center justify-center shrink-0 overflow-hidden">
              {studentData?.photo_url ? (
                <img src={studentData.photo_url} alt={studentData?.display_name || "Student"} className="w-full h-full object-cover" />
              ) : (
                <div className="flex flex-col items-center justify-center text-slate-400">
                  <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                  <span className="text-[8px] font-medium uppercase">No Photo</span>
                </div>
              )}
            </div>
            <div className="flex-1 w-full grid grid-cols-2 sm:grid-cols-4 gap-y-2 gap-x-4 text-[11px]">
              <div><span className="text-slate-400 block text-[9px] uppercase font-bold">Student Name</span><strong className="text-slate-900 block truncate">{studentData?.display_name || '—'}</strong></div>
              <div><span className="text-slate-400 block text-[9px] uppercase font-bold">Class</span><strong className="text-slate-900 block">{studentData?.display_class || '—'}</strong></div>
              <div><span className="text-slate-400 block text-[9px] uppercase font-bold">Section</span><strong className="text-slate-900 block">{studentData?.display_section || 'General Education'}</strong></div>
              <div><span className="text-slate-400 block text-[9px] uppercase font-bold">Series / Option</span><strong className="text-slate-900 block">{studentData?.display_series || '—'}</strong></div>
              <div className="pt-1 border-t border-slate-200"><span className="text-slate-400 block text-[9px] uppercase font-bold">Matricule</span><strong className="text-blue-800 font-mono block">{studentData?.matricule || '—'}</strong></div>
              <div className="pt-1 border-t border-slate-200"><span className="text-slate-400 block text-[9px] uppercase font-bold">Enrolment</span><strong className="text-slate-900 block">{totalStudents !== null ? `${totalStudents} Students` : '—'}</strong></div>
              <div className="pt-1 border-t border-slate-200 text-left sm:text-right"><span className="text-slate-400 block text-[9px] uppercase font-bold">Fees Paid</span><strong className="text-emerald-700 block">{displayPaid}</strong></div>
              <div className="pt-1 border-t border-slate-200 text-left sm:text-right"><span className="text-slate-400 block text-[9px] uppercase font-bold">Fee Balance</span><strong className="text-red-600 block">{displayBalance}</strong></div>
            </div>
          </div>

          <div className="flex justify-between items-center border-b border-slate-200 no-print overflow-x-auto">
            <div className="flex">
              {[1, 2, 3].map((term) => (
                <button key={term} onClick={() => setActiveTerm(term)} className={`px-4 sm:px-5 py-2 text-xs font-bold transition border-b-2 whitespace-nowrap ${activeTerm === term ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-400 hover:text-slate-600'}`}>Term {term}</button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto -mx-1 sm:mx-0">
            <table className="w-full text-left text-xs border border-slate-300 rounded-lg overflow-hidden min-w-[640px] sm:min-w-full print-compact-table">
              <thead className="bg-slate-900 text-white uppercase text-[9px] tracking-wider">
                <tr>
                  <th className="p-2">Subject Name</th>
                  <th className="p-2 text-center">Coef</th>
                  <th className="p-2 text-center">{seqFirstLabel}</th>
                  <th className="p-2 text-center">{seqSecondLabel}</th>
                  <th className="p-2 text-center">Term Score</th>
                  <th className="p-2 text-center">Total Marks</th>
                  <th className="p-2 text-center">Grade</th>
                  <th className="p-2 text-center">Rank</th>
                  <th className="p-2">Instructor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white text-[11px]">
                {isLoading ? (
                  <tr><td colSpan="9" className="p-4 text-center text-slate-400 animate-pulse">Loading academic record...</td></tr>
                ) : subjects.length === 0 ? (
                  <tr><td colSpan="9" className="p-4 text-center text-slate-400 italic">No subject coefficients configured for this class.</td></tr>
                ) : (
                  subjects.map((sub, idx) => {
                    const subName = sub.subject_name || sub.name;
                    const subKey = subName.toLowerCase().trim();
                    const entry = marksMap[subKey] || {};
                    const seq1 = entry.seq1;
                    const seq2 = entry.seq2;
                    const score = entry.termScore;
                    const coef = Number(sub.coefficient || sub.coef || 1);

                    const seq1Num = Number(seq1);
                    const seq2Num = Number(seq2);
                    const scoreNum = Number(score);

                    const isSeq1Valid = seq1 !== undefined && seq1 !== null && seq1 !== '' && !isNaN(seq1Num);
                    const isSeq2Valid = seq2 !== undefined && seq2 !== null && seq2 !== '' && !isNaN(seq2Num);
                    const isScoreValid = score !== undefined && score !== null && score !== '' && !isNaN(scoreNum);

                    const totalScoreVal = isScoreValid ? (scoreNum * coef).toFixed(1) : null;
                    const maxPossible = coef * 20;

                    const seq1TextColor = isSeq1Valid ? (seq1Num >= 10 ? 'text-blue-700 font-bold' : 'text-red-600 font-bold') : 'text-slate-400';
                    const seq2TextColor = isSeq2Valid ? (seq2Num >= 10 ? 'text-blue-700 font-bold' : 'text-red-600 font-bold') : 'text-slate-400';
                    const isPass = isScoreValid && scoreNum >= 10;
                    const scoreTextColor = isScoreValid ? (isPass ? 'text-blue-700 font-bold' : 'text-red-600 font-bold') : 'text-slate-400';

                    const calculatedGrade = isScoreValid ? calculateGrade(scoreNum, isSixthForm) : '—';
                    const gradePass = isPassingGrade(calculatedGrade, isSixthForm);
                    const gradeTextColor =
                      gradePass === true
                        ? 'text-blue-700 font-black'
                        : gradePass === false
                        ? 'text-red-600 font-black'
                        : 'text-slate-800 font-black';

                    const rawRank = subjectRanksMap[subKey];
                    const rankPass = isScoreValid ? isPassingRankScore(scoreNum, isSixthForm) : null;
                    const rankTextColor =
                      rankPass === true
                        ? 'text-blue-700 font-bold'
                        : rankPass === false
                        ? 'text-red-600 font-bold'
                        : 'text-blue-700 font-bold';

                    return (
                      <tr key={sub.id || `${subKey}-${idx}`} className="hover:bg-slate-50">
                        <td className="p-2 font-bold text-slate-900">{subName}</td>
                        <td className="p-2 text-center font-bold">{coef}</td>
                        <td className={`p-2 text-center ${seq1TextColor}`}>{isSeq1Valid ? seq1Num : '—'}</td>
                        <td className={`p-2 text-center ${seq2TextColor}`}>{isSeq2Valid ? seq2Num : '—'}</td>
                        <td className={`p-2 text-center ${scoreTextColor}`}>{isScoreValid ? scoreNum : '—'}</td>
                        <td className={`p-2 text-center font-black ${scoreTextColor}`}>
                          {totalScoreVal !== null ? `${totalScoreVal} / ${maxPossible}` : '—'}
                        </td>
                        <td className={`p-2 text-center ${gradeTextColor}`}>{calculatedGrade}</td>
                        <td className={`p-2 text-center ${rankTextColor}`}>{rawRank ? getOrdinalSuffix(rawRank) : '—'}</td>
                        <td className="p-2 text-slate-600 truncate max-w-[120px]">{sub.instructor || '—'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 bg-blue-900 text-white p-2.5 sm:p-3 rounded-xl text-center">
            <div><span className="text-[8px] sm:text-[9px] text-blue-200 uppercase block font-semibold">Total Points</span><strong className="text-xs sm:text-base">{hasAnyMarks ? `${totalPoints.toFixed(1)} / ${totalCoef * 20}` : '—'}</strong></div>
            <div><span className="text-[8px] sm:text-[9px] text-blue-200 uppercase block font-semibold">Term Average</span><strong className="text-xs sm:text-lg font-black text-amber-300">{termAverage ? `${termAverage} / 20` : '—'}</strong></div>
            <div>
              <span className="text-[8px] sm:text-[9px] text-blue-200 uppercase block font-semibold">Student Rank</span>
              <strong
                className={`text-xs sm:text-base font-extrabold ${
                  studentRank && overallRankIsPass === true
                    ? 'text-sky-300'
                    : studentRank && overallRankIsPass === false
                    ? 'text-red-400'
                    : 'text-white'
                }`}
              >
                {studentRank ? getOrdinalSuffix(studentRank) : '—'}
              </strong>
            </div>
            <div><span className="text-[8px] sm:text-[9px] text-blue-200 uppercase block font-semibold">Class Avg</span><strong className="text-xs sm:text-base">{classAverage ? `${classAverage} / 20` : '—'}</strong></div>
            <div className="col-span-2 sm:col-span-1"><span className="text-[8px] sm:text-[9px] text-blue-200 uppercase block font-semibold">Status</span><strong className={`text-xs sm:text-base font-extrabold ${termStatus === 'Passed' ? 'text-emerald-400' : termStatus === 'Failed' ? 'text-red-400' : 'text-slate-300'}`}>{termStatus || '—'}</strong></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="font-extrabold text-slate-900 uppercase block text-[10px]">Discipline & Conduct</span>
              <p className="text-slate-600 text-[11px]">Unjustified Absences: <strong className="text-slate-900">{disciplineRecord?.absences ?? 0} hrs</strong></p>
              <p className="text-slate-600 text-[11px]">Tardiness: <strong className="text-slate-900">{disciplineRecord?.latecomings || disciplineRecord?.tardiness || 0} times</strong></p>
              <p className="text-slate-700 italic text-[10px] mt-1 truncate">{disciplineRecord?.remarks || disciplineRecord?.punishments ? `"${disciplineRecord.remarks || disciplineRecord.punishments}"` : 'Conduct Satisfactory.'}</p>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
              <span className="font-extrabold text-slate-900 uppercase block text-[10px]">Principal Remarks</span>
              <p className="text-slate-700 italic text-[11px] min-h-[40px]">
                {adminRemarks?.remark_text || adminRemarks?.notice_text ? `"${adminRemarks.remark_text || adminRemarks.notice_text}"` : ''}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-300 grid grid-cols-2 gap-4 sm:gap-8 text-center text-xs">
            <div className="space-y-6 sm:space-y-8">
              <p className="font-bold text-slate-800 uppercase text-[10px]">Vice-Principal / Senior Master</p>
              <div className="border-b border-dashed border-slate-400 mx-2 sm:mx-6"></div>
              <p className="text-[9px] text-slate-400 italic">Signature & Stamp</p>
            </div>
            <div className="space-y-6 sm:space-y-8">
              <p className="font-bold text-slate-800 uppercase text-[10px]">The Principal</p>
              <div className="border-b border-dashed border-slate-400 mx-2 sm:mx-6"></div>
              <p className="text-[9px] text-slate-400 italic">Signature & Stamp</p>
            </div>
          </div>

        </div>

        {appDeveloper && <div className="text-center py-1 text-[10px] text-slate-500 font-medium no-print">{appDeveloper}</div>}
      </div>
    </div>
  );
}

export default function GeneralStudentReportCard(props) {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500 text-sm font-medium">Loading Student Report Card...</div>}>
      <GeneralEducationReportContent {...props} />
    </Suspense>
  );
}