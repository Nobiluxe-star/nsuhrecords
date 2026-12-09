import { supabase } from '../../../lib/supabase';
import { getCurrentAcademicYear } from '../../../lib/academicYear';

/**
 * Service to manage database operations and real-time listeners for Pre-Mock and Mock examinations.
 * Uses the `mockmarks` table with full multi-tenant isolation via `school_id`.
 * Supports General Education, Technical Commercial (STT), and Technical Industrial (IND).
 */

// 1. Fetch marks for specific exam scope
export async function fetchMockMarks({ schoolId, section, classLevels, examType }) {
  if (!schoolId || !section) return [];

  const currentYear = getCurrentAcademicYear();

  const isPreMock = String(examType || '').toLowerCase().includes('pre');
  const examTypeVariants = isPreMock
    ? ['PRE_MOCK', 'Pre-Mock', 'PRE-MOCK', 'Pre_Mock']
    : ['MOCK', 'Mock'];

  const { data, error } = await supabase
    .from('mockmarks')
    .select('*')
    .eq('school_id', schoolId)
    .eq('section', section)
    .in('exam_type', examTypeVariants)
    .eq('academic_year', currentYear)
    .order('updated_at', { ascending: false })
    .limit(10000);

  if (error) {
    console.error('Error fetching mock marks:', error.message);
    return [];
  }

  return data || [];
}

// 2. Live upsert mark record
export async function saveMockMark({
  schoolId,
  studentId,
  matricule,
  section,
  classLevel,
  tradesSeries = null,
  subjectName,
  examType,
  mark100,
  letterGrade,
  userId
}) {
  if (!schoolId || !studentId || !subjectName || !examType) return null;

  const currentYear = getCurrentAcademicYear();

  const payload = {
    school_id: schoolId,
    student_id: studentId,
    matricule,
    section,
    classLevel,
    trades_series: tradesSeries,
    subject_name: subjectName,
    exam_type: examType,
    academic_year: currentYear,
    mark_100: Number(mark100) || 0,
    letter_grade: letterGrade,
    updated_by: userId,
    updated_at: new Date().toISOString()
  };

  const { data, error } = await supabase
    .from('mockmarks')
    .upsert(payload, {
      onConflict: 'school_id,student_id,subject_name,exam_type,academic_year'
    })
    .select()
    .single();

  if (error) {
    console.error('Error saving mock mark:', error.message);
    return null;
  }

  return data;
}

// 3. Realtime listener for live updates across connected clients
export function subscribeToMockMarks({ schoolId, section, examType, onUpdate }) {
  if (!schoolId) return () => {};

  const channelName = `mockmarks_realtime_${schoolId}_${examType}`;
  const isPreMockTarget = String(examType || '').toLowerCase().includes('pre');

  const subscription = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*', // Listen to INSERT, UPDATE, and DELETE
        schema: 'public',
        table: 'mockmarks',
        filter: `school_id=eq.${schoolId}`
      },
      (payload) => {
        if (!payload.new) return;
        const isPreMockIncoming = String(payload.new.exam_type || '').toLowerCase().includes('pre');
        if (payload.new.section === section && isPreMockIncoming === isPreMockTarget) {
          onUpdate(payload.new);
        }
      }
    )
    .subscribe();

  // Return unsubscribe cleanup function
  return () => {
    supabase.removeChannel(subscription);
  };
}

/**
 * 4. Comprehensive Helper to compute letter grades across all 3 Cameroonian Sections & Levels:
 *
 * - General Education O-Level (Forms 1–5):
 *     >=75: A | >=60: B | >=50: C | >=40: D | >=30: E | <30: U
 *     Passes: A, B, C
 * - General Education A-Level (Lower/Upper Sixth):
 *     >=75: A | >65: B | >=52: C | >=43: D | >=38: E | >=30: O | <30: F
 *     Passes: A, B, C, D, E | O (Subsidiary) | F (Fail)
 *
 * - Technical Commercial (STT) Intermediate (Forms 4–5):
 *     >=75: A | >=60: B | >=50: C | >=40: D | >=30: E | <30: U
 *     Passes: A, B, C
 * - Technical Commercial (STT) Advanced (Lower/Upper Sixth):
 *     >=75: A | >=65: B | >=50: C | >=45: D | >=38: E | >=30: O | <30: F
 *     Passes: A, B, C, D, E | O (Subsidiary) | F (Fail)
 *
 * - Technical Industrial (IND) Intermediate (Years 4–5):
 *     >=75: A | >=65: B | >=50: C | >=40: D | >=30: E | <30: U
 *     Passes: A, B, C
 * - Technical Industrial (IND) Advanced (Lower/Upper Sixth):
 *     >=75: A | >=65: B | >=55: C | >=45: D | >=38: E | >=30: O | <30: F
 *     Passes: A, B, C, D, E | O (Subsidiary) | F (Fail)
 *
 * @param {number|string} score - Score out of 100
 * @param {string} section - 'General Education', 'Technical Commercial', or 'Technical Industrial'
 * @param {boolean} isAdvancedOrALevel - True if class is Lower Sixth or Upper Sixth
 */
export function calculateGradeFrom100(score, section = 'General Education', isAdvancedOrALevel = false) {
  if (score === null || score === undefined || score === '' || Number.isNaN(Number(score))) {
    return isAdvancedOrALevel ? 'F' : 'U';
  }

  const mark = Number(score);
  const sec = String(section || '').toLowerCase().trim();

  // 1. TECHNICAL INDUSTRIAL (IND)
  if (sec.includes('industrial') || sec === 'ind') {
    if (isAdvancedOrALevel) {
      if (mark >= 75) return 'A';
      if (mark >= 65) return 'B';
      if (mark >= 55) return 'C';
      if (mark >= 45) return 'D';
      if (mark >= 38) return 'E';
      if (mark >= 30) return 'O';
      return 'F';
    }
    if (mark >= 75) return 'A';
    if (mark >= 65) return 'B';
    if (mark >= 50) return 'C';
    if (mark >= 40) return 'D';
    if (mark >= 30) return 'E';
    return 'U';
  }

  // 2. TECHNICAL COMMERCIAL (STT)
  if (sec.includes('commercial') || sec === 'stt') {
    if (isAdvancedOrALevel) {
      if (mark >= 75) return 'A';
      if (mark >= 65) return 'B';
      if (mark >= 50) return 'C';
      if (mark >= 45) return 'D';
      if (mark >= 38) return 'E';
      if (mark >= 30) return 'O';
      return 'F';
    }
    if (mark >= 75) return 'A';
    if (mark >= 60) return 'B';
    if (mark >= 50) return 'C';
    if (mark >= 40) return 'D';
    if (mark >= 30) return 'E';
    return 'U';
  }

  // 3. GENERAL EDUCATION (O-Level & A-Level)
  if (isAdvancedOrALevel) {
    if (mark >= 75) return 'A';
    if (mark > 65) return 'B';
    if (mark >= 52) return 'C';
    if (mark >= 43) return 'D';
    if (mark >= 38) return 'E';
    if (mark >= 30) return 'O';
    return 'F';
  }

  if (mark >= 75) return 'A';
  if (mark >= 60) return 'B';
  if (mark >= 50) return 'C';
  if (mark >= 40) return 'D';
  if (mark >= 30) return 'E';
  return 'U';
}

/**
 * 5. Helper to verify if a letter grade is considered a PASS per section/level
 * - Intermediate / O-Level (all 3 sections): A, B, C
 * - Advanced / A-Level (all 3 sections): A, B, C, D, E (O is Subsidiary, F is Fail)
 */
export function isPassingGrade(grade, section = 'General Education', isAdvancedOrALevel = false) {
  if (!grade) return false;
  const g = String(grade).toUpperCase().trim();

  if (isAdvancedOrALevel) {
    return ['A', 'B', 'C', 'D', 'E'].includes(g);
  }

  return ['A', 'B', 'C'].includes(g);
}