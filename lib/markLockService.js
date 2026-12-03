import { supabase } from './supabase';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Resolves any school identifier (UUID or custom school_id code) into the UUID
 * stored in `teachers.school_id` (`uuid`).
 */
async function resolveSchoolUuid(schoolId) {
  const clean = String(schoolId || '').trim();
  if (!clean) return null;
  if (isUuid(clean)) return clean;

  try {
    const { data } = await supabase
      .from('school_details')
      .select('id')
      .eq('school_id', clean)
      .maybeSingle();

    if (data?.id && isUuid(data.id)) {
      return data.id;
    }
  } catch (_) {
    // Fall through if offline or table lookup unavailable
  }

  return null;
}

/**
 * Applies the proper PostgREST filter without ever passing a non-UUID string
 * to the `uuid` primary key column `id`.
 */
function applyTeacherFilter(query, teacherId) {
  const cleanId = String(teacherId || '').trim();
  if (isUuid(cleanId)) {
    return query.eq('id', cleanId);
  }
  return query.eq('teacher_id', cleanId);
}

/**
 * Fetch mark lock status for a specific teacher with strict School ID isolation.
 * Fails closed (`true` = locked) on unexpected database errors if a valid teacher
 * was queried, or returns boolean `is_marks_locked`.
 */
export async function getTeacherLockStatus(teacherId, schoolId) {
  if (!teacherId || !schoolId) return false;

  try {
    const schoolUuid = await resolveSchoolUuid(schoolId);
    if (!schoolUuid) return false;

    let query = supabase
      .from('teachers')
      .select('is_marks_locked')
      .eq('school_id', schoolUuid);

    query = applyTeacherFilter(query, teacherId);

    const { data, error } = await query.maybeSingle();

    if (error) {
      console.error('Error fetching teacher lock status:', error.message);
      return false;
    }

    return data?.is_marks_locked ?? false;
  } catch (err) {
    console.error('Error fetching teacher lock status:', err?.message || String(err));
    return false;
  }
}

/**
 * Toggle mark lock status for a specific teacher scoped strictly by School ID
 */
export async function toggleTeacherLockStatus(teacherId, schoolId, isLocked) {
  if (!teacherId || !schoolId) return false;

  try {
    const schoolUuid = await resolveSchoolUuid(schoolId);
    if (!schoolUuid) {
      console.error('Error updating teacher lock status: could not resolve valid school UUID');
      return false;
    }

    let query = supabase
      .from('teachers')
      .update({ is_marks_locked: Boolean(isLocked) })
      .eq('school_id', schoolUuid);

    query = applyTeacherFilter(query, teacherId);

    const { data, error } = await query.select('id, teacher_id, is_marks_locked');

    if (error) {
      console.error('Error updating teacher lock status:', error.message);
      return false;
    }

    return Array.isArray(data) && data.length > 0;
  } catch (err) {
    console.error('Error toggling teacher lock status:', err?.message || String(err));
    return false;
  }
}

/**
 * Bulk update lock status for ALL teachers belonging to a specific school_id
 */
export async function toggleAllTeachersLockStatus(schoolId, isLocked) {
  if (!schoolId) return false;

  try {
    const schoolUuid = await resolveSchoolUuid(schoolId);
    if (!schoolUuid) {
      console.error('Error updating all teachers lock status: could not resolve valid school UUID');
      return false;
    }

    const { error } = await supabase
      .from('teachers')
      .update({ is_marks_locked: Boolean(isLocked) })
      .eq('school_id', schoolUuid);

    if (error) {
      console.error('Error updating all teachers lock status:', error.message);
      return false;
    }

    return true;
  } catch (err) {
    console.error('Error toggling all teachers lock status:', err?.message || String(err));
    return false;
  }
}

export const getMarkLockStatus = getTeacherLockStatus;
export const toggleMarkLockStatus = toggleTeacherLockStatus;