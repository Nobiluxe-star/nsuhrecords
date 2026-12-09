'use client';

import { useState, useEffect } from 'react';

function compressLogoToDataURL(file, maxSize = 256) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxSize || height > maxSize) {
          if (width > height) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          } else {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png', 0.85));
      };
      img.onerror = () => resolve(event.target.result);
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function purgeReportCardCaches() {
  if (typeof window === 'undefined') return;
  Object.keys(localStorage).forEach((k) => {
    if (
      k.startsWith('bg_cache_') ||
      k.startsWith('bc_cache_') ||
      k.startsWith('bi_cache_') ||
      k.startsWith('ind_marksheet_') ||
      k.startsWith('tc_marksheet_') ||
      k.startsWith('nsuh_marksheet_')
    ) {
      localStorage.removeItem(k);
    }
  });
  if ('indexedDB' in window) {
    try {
      window.indexedDB.deleteDatabase('ClassLogsBulkReportsDB');
      window.indexedDB.deleteDatabase('ClassLogsBulkIndustrialDB');
      window.indexedDB.deleteDatabase('ClassLogsBulkCommercialDB');
    } catch {
      // Ignore if database is locked
    }
  }
}

function safeSetStorage(key, val) {
  if (typeof window === 'undefined' || !key) return;
  try {
    localStorage.setItem(key, val);
  } catch {
    try {
      purgeReportCardCaches();
      localStorage.setItem(key, val);
    } catch {
      // Silent fallback if storage remains full
    }
  }
}

export default function SchoolParametersConfig({ activeSchool, deleteBanner, setDeleteBanner, getCurrentAcademicYear, supabase }) {
  // --- Form State ---
  const [schoolOfficialName, setSchoolOfficialName] = useState(activeSchool?.name || activeSchool?.institution_name || '');
  const [schoolMotto, setSchoolMotto] = useState('');
  const [schoolRegion, setSchoolRegion] = useState('');
  const [schoolDivision, setSchoolDivision] = useState('');
  const [schoolLogo, setSchoolLogo] = useState('');
  const [schoolContact, setSchoolContact] = useState('');
  const [schoolEmail, setSchoolEmail] = useState('');
  const [academicYearStartDate, setAcademicYearStartDate] = useState('');
  const [academicYearEndDate, setAcademicYearEndDate] = useState('');
  const [schoolLocation, setSchoolLocation] = useState('');
  const [schoolRules, setSchoolRules] = useState('');
  const [rulesFileUrl, setRulesFileUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // --- Fail-Safe Hydration Engine ---
  useEffect(() => {
    let isMounted = true;
    const CACHE_KEY = activeSchool?.id 
      ? `cached_school_details_${activeSchool.id}` 
      : activeSchool?.school_id 
      ? `cached_school_details_${activeSchool.school_id}`
      : null;

    const sanitize = (val) => (val && val !== 'EMPTY' && val !== 'NULL' ? val : '');

    // 1. Instant Cache Load (0ms speed)
    const loadFromCache = () => {
      try {
        const localData = CACHE_KEY ? localStorage.getItem(CACHE_KEY) : null;
        if (localData) {
          const parsed = JSON.parse(localData);
          if (sanitize(parsed.name)) setSchoolOfficialName(sanitize(parsed.name));
          setSchoolMotto(sanitize(parsed.motto));
          setSchoolRegion(sanitize(parsed.region));
          setSchoolDivision(sanitize(parsed.division || parsed.subdivision));
          setSchoolLogo(sanitize(parsed.logo_url || parsed.logo));
          setSchoolContact(sanitize(parsed.contact_line));
          setSchoolEmail(sanitize(parsed.official_email));
          setSchoolLocation(sanitize(parsed.address_location || parsed.address || parsed.location));
          setSchoolRules(sanitize(parsed.rules_and_regulations));
          setRulesFileUrl(sanitize(parsed.rules_file_url));
          setAcademicYearStartDate(sanitize(parsed.academic_year_start_date));
          setAcademicYearEndDate(sanitize(parsed.academic_year_end_date));
        }
      } catch (e) {
        console.warn('Cache load error:', e);
      }
    };

    loadFromCache();

    // 2. Safety Timeout: Force disable loader after 4 seconds max
    const timer = setTimeout(() => {
      if (isMounted) setIsLoading(false);
    }, 4000);

    // 3. Silent Supabase Background Fetch (school_details is single source of truth)
    async function syncWithSupabase() {
      const hasCachedData = typeof window !== 'undefined' && CACHE_KEY ? localStorage.getItem(CACHE_KEY) : null;
      if (!hasCachedData) setIsLoading(true);

      try {
        if (!supabase) return;

        const targetSchoolId = activeSchool?.school_id || activeSchool?.id;
        const targetName = activeSchool?.name || activeSchool?.institution_name;

        let detailsData = null;

        if (targetSchoolId) {
          const { data } = await supabase
            .from('school_details')
            .select('*')
            .eq('school_id', targetSchoolId)
            .maybeSingle();
          detailsData = data;
        }

        if (!detailsData && targetName) {
          const { data } = await supabase
            .from('school_details')
            .select('*')
            .ilike('name', `%${targetName}%`)
            .maybeSingle();
          detailsData = data;
        }

        if (!detailsData) {
          const { data } = await supabase
            .from('school_details')
            .select('*')
            .limit(1)
            .maybeSingle();
          detailsData = data;
        }

        if (isMounted && detailsData) {
          const logo = sanitize(detailsData.logo_url);
          const dbOfficialName = sanitize(detailsData.name) || activeSchool?.name || activeSchool?.institution_name || '';

          setSchoolOfficialName(dbOfficialName);
          setSchoolMotto(sanitize(detailsData.motto));
          setSchoolRegion(sanitize(detailsData.region));
          setSchoolDivision(sanitize(detailsData.division || detailsData.subdivision));
          setSchoolLogo(logo);
          setSchoolContact(sanitize(detailsData.contact_line));
          setSchoolEmail(sanitize(detailsData.official_email));
          setSchoolLocation(sanitize(detailsData.address_location || detailsData.address || detailsData.location));
          setSchoolRules(sanitize(detailsData.rules_and_regulations));
          setRulesFileUrl(sanitize(detailsData.rules_file_url));
          setAcademicYearStartDate(sanitize(detailsData.academic_year_start_date));
          setAcademicYearEndDate(sanitize(detailsData.academic_year_end_date));

          if (typeof window !== 'undefined') {
            if (CACHE_KEY) safeSetStorage(CACHE_KEY, JSON.stringify(detailsData));
            safeSetStorage('active_school_details', JSON.stringify(detailsData));
            if (logo) {
              safeSetStorage('active_school_logo', logo);
              window.dispatchEvent(new Event('school-logo-updated'));
            }
          }
        }
      } catch (err) {
        console.error('Background fetch failed:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    syncWithSupabase();

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [activeSchool, supabase]);

  // --- Handlers ---
  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const compressedDataUrl = await compressLogoToDataURL(file, 256);
    setSchoolLogo(compressedDataUrl);

    if (typeof window !== 'undefined') {
      safeSetStorage('active_school_logo', compressedDataUrl);
      window.dispatchEvent(new Event('school-logo-updated'));
    }
  };

  const handleRulesFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setRulesFileUrl(reader.result);
      reader.readAsDataURL(file);
    }
  };

  // --- Save Handler ---
  const handleSaveSchoolDetails = async (e) => {
    if (e) e.preventDefault();
    if (isSaving) return;

    setIsSaving(true);

    const targetSchoolId = activeSchool?.school_id || activeSchool?.id || 'demo-school-id';
    const resolvedOfficialName =
      schoolOfficialName ||
      activeSchool?.name ||
      activeSchool?.institution_name ||
      'Demo School';

    if (!supabase) {
      if (typeof setDeleteBanner === 'function') {
        setDeleteBanner({ type: 'error', message: 'Database connection client unavailable.' });
      }
      setIsSaving(false);
      return;
    }

    try {
      const payload = {
        school_id: targetSchoolId,
        name: resolvedOfficialName,
        logo_url: schoolLogo || '',
        motto: schoolMotto || '',
        region: schoolRegion || '',
        division: schoolDivision || '',
        contact_line: schoolContact || '',
        official_email: schoolEmail || '',
        rules_and_regulations: schoolRules || '',
        rules_file_url: rulesFileUrl || '',
        academic_year_start_date: academicYearStartDate || null,
        academic_year_end_date: academicYearEndDate || null,
        address_location: schoolLocation || '',
        updated_at: new Date().toISOString()
      };

      let { error } = await supabase
        .from('school_details')
        .upsert(payload, { onConflict: 'school_id' });

      if (error && error.message?.includes('Failed to fetch')) {
        await new Promise((res) => setTimeout(res, 500));
        const retryResult = await supabase
          .from('school_details')
          .upsert(payload, { onConflict: 'school_id' });
        error = retryResult.error;
      }

      if (error) {
        if (typeof setDeleteBanner === 'function') {
          const customMessage = error.code === '42501' || error.message?.includes('row-level security')
            ? 'You do not have authorization to perform this action. Please log in or check permissions.'
            : 'Unable to save school details. Please try again or contact your administrator.';

          setDeleteBanner({ type: 'error', message: customMessage });
        }
      } else {
        // --- Purge stale report card caches & write fresh school_details ---
        if (typeof window !== 'undefined') {
          purgeReportCardCaches();

          const cacheKey = activeSchool?.id
            ? `cached_school_details_${activeSchool.id}`
            : activeSchool?.school_id
            ? `cached_school_details_${activeSchool.school_id}`
            : null;
          if (cacheKey) safeSetStorage(cacheKey, JSON.stringify(payload));
          safeSetStorage('cached_school_details_v1', JSON.stringify(payload));
          safeSetStorage('active_school_details', JSON.stringify(payload));

          if (payload.logo_url) {
            safeSetStorage('active_school_logo', payload.logo_url);
            window.dispatchEvent(new Event('school-logo-updated'));
          }
          if (payload.academic_year_start_date) {
            safeSetStorage('academic_year_start_date', payload.academic_year_start_date);
          }
        }

        if (typeof setDeleteBanner === 'function') {
          setDeleteBanner({ type: 'success', message: 'School parameters updated successfully!' });
          setTimeout(() => setDeleteBanner(null), 4000);
        }
      }
    } catch (err) {
      if (typeof setDeleteBanner === 'function') {
        setDeleteBanner({ type: 'error', message: 'Network error. Please try saving again.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-[#0b1329] border border-gray-800 p-4 sm:p-8 rounded-2xl w-full max-w-7xl mx-auto shadow-2xl space-y-6">
      <div className="flex items-center justify-between border-b border-gray-800 pb-3">
        <h2 className="text-lg font-bold text-white">School Parameters & Configuration</h2>
        {isLoading && <span className="text-xs text-amber-400 animate-pulse font-medium">Fetching details...</span>}
      </div>

      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">School Official Name</label>
          <input
            type="text"
            value={schoolOfficialName}
            disabled
            className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-gray-400 cursor-not-allowed"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">School Motto</label>
          <input
            type="text"
            value={schoolMotto}
            onChange={(e) => setSchoolMotto(e.target.value)}
            placeholder="e.g. Discipline, Hard Work, Success"
            className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">School Region (MINSEC Delegation)</label>
            <input
              type="text"
              value={schoolRegion}
              onChange={(e) => setSchoolRegion(e.target.value)}
              placeholder="e.g. NORTH WEST REGION"
              className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">School Division (MINESEC Delegation)</label>
            <input
              type="text"
              value={schoolDivision}
              onChange={(e) => setSchoolDivision(e.target.value)}
              placeholder="e.g. MEZAM DIVISION"
              className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">School Official Logo</label>
          <div className="flex items-center space-x-4">
            {schoolLogo && (
              <img
                src={schoolLogo}
                alt="School Logo Preview"
                className="h-16 w-16 object-contain rounded-lg border border-gray-700 bg-white p-1"
              />
            )}
            <input
              type="file"
              accept="image/*"
              onChange={handleLogoUpload}
              className="block w-full text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-amber-500 file:text-gray-900 hover:file:bg-amber-400 cursor-pointer"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Administrator Contact Line</label>
          <input
            type="text"
            value={schoolContact}
            onChange={(e) => setSchoolContact(e.target.value)}
            className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">School Official Email</label>
          <input
            type="email"
            value={schoolEmail}
            onChange={(e) => setSchoolEmail(e.target.value)}
            placeholder="e.g. admin@school.cm"
            className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Academic Year</label>
          <input
            type="text"
            value={activeSchool?.academic_year || (typeof getCurrentAcademicYear === 'function' ? getCurrentAcademicYear() : '2026/2027')}
            disabled
            readOnly
            className="w-full bg-[#111827] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-gray-400 cursor-not-allowed"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 my-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">Academic Year Start Date</label>
            <input
              type="date"
              value={academicYearStartDate}
              onChange={(e) => setAcademicYearStartDate(e.target.value)}
              className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">Academic Year End Date</label>
            <input
              type="date"
              value={academicYearEndDate}
              onChange={(e) => setAcademicYearEndDate(e.target.value)}
              className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">Address / Location</label>
          <input
            type="text"
            value={schoolLocation}
            onChange={(e) => setSchoolLocation(e.target.value)}
            className="w-full bg-[#1f2937] border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1">School Rules & Regulations</label>
          <textarea
            rows={6}
            value={schoolRules}
            onChange={(e) => setSchoolRules(e.target.value)}
            placeholder="Type, paste, or format internal school rules, policies, or code of conduct..."
            className="w-full bg-white border border-gray-300 rounded-lg p-3 text-sm text-gray-900 focus:outline-none"
          />
        </div>

        <div className="bg-[#1f2937] p-3 rounded-lg border border-gray-700 mt-3">
          <label className="block text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">Upload Official Rules Document (PDF / WORD — MAX 0.5MB)</label>
          <input
            type="file"
            accept=".pdf,.doc,.docx"
            onChange={handleRulesFileUpload}
            className="block w-full text-xs text-gray-300 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-500 cursor-pointer"
          />
          {rulesFileUrl && (
            <p className="mt-2 text-xs text-green-400 font-medium truncate">
              Attached: {rulesFileUrl}
            </p>
          )}
        </div>
      </div>

      {deleteBanner && (
        <div className={`mb-4 p-4 rounded-xl flex items-center justify-between text-sm font-medium animate-fade-in ${
          deleteBanner.type === 'error' || deleteBanner.isError
            ? 'bg-rose-500/10 border border-rose-500/30 text-rose-400'
            : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
        }`}>
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
            </svg>
            <span>{typeof deleteBanner === 'string' ? deleteBanner : deleteBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setDeleteBanner && setDeleteBanner(null)}
            className="opacity-70 hover:opacity-100 text-xs uppercase tracking-wider font-semibold ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      <button
        type="button"
        disabled={isSaving}
        onClick={handleSaveSchoolDetails}
        className={`w-full text-white font-bold py-3.5 px-6 rounded-xl transition-all duration-200 shadow-lg flex items-center justify-center space-x-2 active:scale-[0.98] ${
          isSaving
            ? 'bg-blue-600/70 cursor-not-allowed opacity-80'
            : 'bg-blue-600 hover:bg-blue-500 hover:shadow-blue-500/25 active:bg-blue-700 cursor-pointer'
        }`}
      >
        {isSaving ? (
          <>
            <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            <span>Saving Parameters...</span>
          </>
        ) : (
          <span>Save Changes</span>
        )}
      </button>
    </div>
  );
}