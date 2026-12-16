'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { supabase } from '../../../lib/supabase';
import { getCurrentAcademicYear } from '../../../lib/academicYear';
import {
  INDUSTRIAL_TRADE_SERIES,
  TECHNICAL_INDUSTRIAL_CATALOG,
  ALL_SUBJECTS_LIST
} from '../../../app/admin-dashboard/page';

const IDB_NAME = 'ClassLogsTechnicalIndustrialMockDB';
const IDB_STORE = 'tech_ind_mock_cache';

function openMockIDB() {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function idbGet(key) {
  const db = await openMockIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function idbSet(key, value) {
  const db = await openMockIDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (_) {
      resolve();
    }
  });
}

function readLocalJson(key, fallback = null) {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeLocalJson(key, value) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {
    // Ignore storage quota errors
  }
}

function normalizeClassName(val) {
  return String(val || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTrade(val) {
  const s = String(val || '').trim();
  if (!s || s.toUpperCase() === 'N/A' || s.toUpperCase() === 'NONE') return '';
  return s;
}

// Lazy lookup map from ALL_SUBJECTS_LIST (avoids circular TDZ issues)
let _cachedSubjectCatalogMap = null;
function getSubjectCatalogMap() {
  if (_cachedSubjectCatalogMap) return _cachedSubjectCatalogMap;
  const map = new Map();
  try {
    if (Array.isArray(ALL_SUBJECTS_LIST)) {
      ALL_SUBJECTS_LIST.forEach((item) => {
        if (item?.name) {
          map.set(String(item.name).toLowerCase().trim(), String(item.category || '').trim());
        }
      });
      _cachedSubjectCatalogMap = map;
    }
  } catch (_) {
    // Ignore until initialized
  }
  return map;
}

// Official CGCEB / MINSEC TVEE Industrial Specialty Badge & Code Resolver
function resolveMinsecIndustrialSpecialtyBadge(tradeName) {
  const t = String(tradeName || '').toLowerCase().trim();
  if (!t) return { code: 'TVEE-IND', label: 'General Industrial' };

  if (
    t.includes('bespoke') ||
    t.includes('tailor') ||
    t.includes('fashion') ||
    t.includes('clothing') ||
    t.includes('garment') ||
    t.includes('ih')
  ) {
    return { code: 'BEST (IH)', label: 'Bespoke Tailoring' };
  }
  if (
    t.includes('building') ||
    t.includes('civil') ||
    t.includes('masonry') ||
    t.includes('f4-ba') ||
    t.includes('ce-bc')
  ) {
    return { code: 'CE-BC (F4-BA)', label: 'Civil Engineering – Building Construction' };
  }
  if (
    t.includes('electrical') ||
    t.includes('power') ||
    t.includes('electrotechn') ||
    t.includes('f3') ||
    t.includes('eps')
  ) {
    return { code: 'EPS (F3)', label: 'Electrical Power Systems' };
  }
  if (t.includes('electronic') || t.includes('f2') || t.includes('eln')) {
    return { code: 'ELN (F2)', label: 'Electronics' };
  }
  if (
    t.includes('automobile') ||
    t.includes('motor') ||
    t.includes('auto') ||
    t.includes('arm') ||
    t.includes('ma')
  ) {
    return { code: 'ARM (MA)', label: 'Automobile Repair Mechanics' };
  }
  if (
    t.includes('manufactur') ||
    t.includes('mechanical') ||
    t.includes('fitting') ||
    t.includes('machin') ||
    t.includes('f1') ||
    t.includes('mame')
  ) {
    return { code: 'MAME (F1)', label: 'Manufacturing Mechanics' };
  }
  if (
    t.includes('carpentry') ||
    t.includes('joinery') ||
    t.includes('wood') ||
    t.includes('cabinet') ||
    t.includes('meb')
  ) {
    return { code: 'CJ (MEB)', label: 'Carpentry and Joinery' };
  }
  if (
    t.includes('plumb') ||
    t.includes('sanitary') ||
    t.includes('pipe') ||
    t.includes('isrh') ||
    t.includes('pis')
  ) {
    return { code: 'PIS (ISRH)', label: 'Plumbing and Installation Systems' };
  }
  if (
    t.includes('weld') ||
    t.includes('fabricat') ||
    t.includes('sheet metal') ||
    t.includes('boilermak') ||
    t.includes('mf')
  ) {
    return { code: 'WF (MF)', label: 'Welding and Fabrication' };
  }
  if (
    t.includes('refrigerat') ||
    t.includes('air condition') ||
    t.includes('hvac') ||
    t.includes('f5')
  ) {
    return { code: 'HVAC (F5)', label: 'Air Conditioning and Ventilation' };
  }
  if (t.includes('bodywork') || t.includes('paint') || t.includes('abp')) {
    return { code: 'ABP (MA)', label: 'Automobile Bodywork and Painting' };
  }

  return {
    code: String(tradeName).slice(0, 12).toUpperCase(),
    label: tradeName
  };
}

// Official CGCEB / MINSEC TVEE Industrial Subject Code & Module Classifier
// Handles both official GCE combined syllabus titles and real school split subjects
function resolveMinsecIndustrialSubjectMeta(subjectName, tradeName = '', isAdvanced = false) {
  const s = String(subjectName || '').toLowerCase().trim();
  const t = String(tradeName || '').toLowerCase().trim();

  // Exclude non-GCE complementary physical/manual subjects
  if (
    s.includes('sport') ||
    s.includes('physical education') ||
    s.includes('manual labour') ||
    s.includes('manual labor')
  ) {
    return { minsecCode: 'COMP', moduleType: 'EXCLUDED' };
  }

  // Flag Health, Safety, and Environment (HSE) strictly as GENERAL (NEVER Core/Specialty)
  if (
    s === 'hse' ||
    s.includes('health, safety') ||
    s.includes('health and safety') ||
    s.includes('hygiene') ||
    s.includes('environment')
  ) {
    return { minsecCode: isAdvanced ? '0700' : '0500', moduleType: 'GENERAL' };
  }

  // === 1. BESPOKE TAILORING — BEST (IH) ===
  if (
    s.includes('pattern drafting') ||
    s.includes('pattern making') ||
    s.includes('garment construction')
  ) {
    return { minsecCode: isAdvanced ? '7190' : '5190', moduleType: 'SPECIALTY' };
  }
  if (s.includes('textile') || s.includes('hardware technology')) {
    return { minsecCode: isAdvanced ? '7180' : '5180', moduleType: 'SPECIALTY' };
  }
  if (s.includes('fashion drawing') || s.includes('fashion and fabric')) {
    return { minsecCode: isAdvanced ? '7185' : '5185', moduleType: 'SPECIALTY' };
  }
  if (s.includes('work organization') || s.includes('work organisation')) {
    return { minsecCode: isAdvanced ? '7195' : '5195', moduleType: 'RELATED' };
  }

  // === 2. CIVIL ENGINEERING – BUILDING CONSTRUCTION — CE-BC (F4-BA) ===
  if (
    s.includes('construction technology') ||
    s.includes('construction processes') ||
    s.includes('building practice')
  ) {
    return { minsecCode: isAdvanced ? '7200' : '5200', moduleType: 'SPECIALTY' };
  }
  if (s.includes('building construction drawing') || s.includes('building drawing')) {
    return { minsecCode: isAdvanced ? '7225' : '5225', moduleType: 'SPECIALTY' };
  }
  if (
    s.includes('survey') ||
    s.includes('soil mechanics') ||
    s.includes('quantities') ||
    s.includes('estimate') ||
    s.includes('reinforced concrete') ||
    s.includes('topography')
  ) {
    return { minsecCode: isAdvanced ? '7230' : '5230', moduleType: 'SPECIALTY' };
  }

  // === 3. ELECTRICAL POWER SYSTEMS — EPS (F3) & ELECTRONICS — ELN (F2) ===
  if (s.includes('electrical machine')) {
    return { minsecCode: isAdvanced ? '7235' : '5235', moduleType: 'SPECIALTY' };
  }
  if (s.includes('electrical circuit') || s.includes('electrical and electronic circuit')) {
    return { minsecCode: isAdvanced ? '7240' : '5240', moduleType: 'SPECIALTY' };
  }
  if (
    s.includes('electrical and electronic technology') ||
    s.includes('electrical technology') ||
    s.includes('electrical diagram')
  ) {
    const isAuto = t.includes('auto') || t.includes('motor') || t.includes('arm');
    return {
      minsecCode: isAuto ? (isAdvanced ? '7135' : '5135') : isAdvanced ? '7245' : '5245',
      moduleType: 'SPECIALTY'
    };
  }
  if (
    s.includes('electronic circuit') ||
    s.includes('electronic system') ||
    s.includes('photovoltaic') ||
    s.includes('digital electronic') ||
    s.includes('analogue electronic')
  ) {
    return { minsecCode: isAdvanced ? '7255' : '5255', moduleType: 'SPECIALTY' };
  }

  // === 4. AUTOMOBILE & MANUFACTURING MECHANICS — ARM (MA) / MAME (F1) ===
  if (s.includes('material technology') || s.includes('workshop process')) {
    return { minsecCode: isAdvanced ? '7130' : '5130', moduleType: 'SPECIALTY' };
  }
  if (
    s.includes('mechanical technology') ||
    s.includes('mechanical practical') ||
    s.includes('thermal engine') ||
    s.includes('automobile')
  ) {
    return { minsecCode: isAdvanced ? '7140' : '5140', moduleType: 'SPECIALTY' };
  }
  if (s.includes('manufacturing process') || s.includes('material science')) {
    return { minsecCode: isAdvanced ? '7380' : '5380', moduleType: 'SPECIALTY' };
  }

  // === 5. CARPENTRY, PLUMBING, WELDING, HVAC & BODYWORK ===
  if (s.includes('carpentry') || s.includes('joinery') || s.includes('woodwork')) {
    return { minsecCode: isAdvanced ? '7495' : '5495', moduleType: 'SPECIALTY' };
  }
  if (s.includes('plumbing') || s.includes('sanitary')) {
    return { minsecCode: isAdvanced ? '7460' : '5460', moduleType: 'SPECIALTY' };
  }
  if (s.includes('welding') || s.includes('fabrication') || s.includes('metal construction')) {
    return { minsecCode: isAdvanced ? '7415' : '5415', moduleType: 'SPECIALTY' };
  }
  if (s.includes('refrigeration') || s.includes('air conditioning') || s.includes('hvac')) {
    return { minsecCode: isAdvanced ? '7300' : '5300', moduleType: 'SPECIALTY' };
  }
  if (s.includes('vehicle technology') || s.includes('bodywork') || s.includes('paint technology')) {
    return { minsecCode: isAdvanced ? '7150' : '5150', moduleType: 'SPECIALTY' };
  }

  // === 6. TRADE-AWARE TECHNICAL / ENGINEERING / MECHANICAL DRAWING ===
  if (s.includes('mechanical construction drawing') || s.includes('mechanical drawing')) {
    const isManufacturing = t.includes('manufactur') || t.includes('mame') || t.includes('f1');
    return {
      minsecCode: isAdvanced ? '7145' : '5145',
      moduleType: isManufacturing ? 'SPECIALTY' : 'RELATED'
    };
  }
  if (s.includes('engineering drawing') || s.includes('technical drawing') || s.includes('industrial drawing')) {
    return { minsecCode: isAdvanced ? '7315' : '5315', moduleType: 'RELATED' };
  }

  // === 7. OFFICIAL MINSEC INDUSTRIAL RELATED SUBJECTS ===
  if (s.includes('engineering science') || s.includes('applied mechanics')) {
    return { minsecCode: isAdvanced ? '7155' : '5155', moduleType: 'RELATED' };
  }
  if (s.includes('math')) {
    return { minsecCode: isAdvanced ? '0770' : '0570', moduleType: 'RELATED' };
  }
  if (s.includes('physics')) {
    return { minsecCode: isAdvanced ? '0780' : '0580', moduleType: 'RELATED' };
  }
  if (s.includes('chemistry')) {
    return { minsecCode: isAdvanced ? '0715' : '0515', moduleType: 'RELATED' };
  }
  if (s.includes('entrepreneurship')) {
    return { minsecCode: isAdvanced ? '7055' : '5055', moduleType: 'RELATED' };
  }

  // === 8. POOL / GENERAL SUBJECTS ===
  if (s.includes('english')) {
    return { minsecCode: isAdvanced ? '0730' : '0530', moduleType: 'GENERAL' };
  }
  if (s.includes('french')) {
    return { minsecCode: isAdvanced ? '0745' : '0545', moduleType: 'GENERAL' };
  }
  if (s.includes('citizenship') || s.includes('civics')) {
    return { minsecCode: '0562', moduleType: 'GENERAL' };
  }
  if (
    s.includes('industrial computing') ||
    s.includes('computer') ||
    s.includes('ict') ||
    s.includes('information technology')
  ) {
    return { minsecCode: isAdvanced ? '0795' : '0595', moduleType: 'GENERAL' };
  }
  if (s.includes('economics')) {
    return { minsecCode: isAdvanced ? '0725' : '0525', moduleType: 'GENERAL' };
  }

  // Fallback by catalog category (never by coefficient magnitude)
  const catalogCategory = getSubjectCatalogMap().get(s) || '';
  if (catalogCategory === 'Industrial Subjects') {
    return { minsecCode: isAdvanced ? '7100' : '5100', moduleType: 'SPECIALTY' };
  }
  return {
    minsecCode: isAdvanced ? '0700' : '0500',
    moduleType: 'GENERAL'
  };
}

let _cachedIndustrialCatalogSet = null;
function getIndustrialCatalogSet() {
  if (_cachedIndustrialCatalogSet) return _cachedIndustrialCatalogSet;
  const set = new Set();
  try {
    if (Array.isArray(TECHNICAL_INDUSTRIAL_CATALOG)) {
      TECHNICAL_INDUSTRIAL_CATALOG.forEach((c) => {
        if (c) {
          set.add(String(c).toLowerCase().trim());
          set.add(normalizeClassName(c));
        }
      });
      _cachedIndustrialCatalogSet = set;
    }
  } catch (_) {
    // Ignore until module initialization completes
  }
  return set;
}

// Strict Industrial class guard — rejects Commercial (F4COM/F5COM) and Grammar (Form 4A/5A/L6S/U6A)
function isIndustrialExamClass(clsName) {
  const raw = String(clsName || '').toLowerCase().trim();
  const norm = normalizeClassName(clsName);
  if (!raw && !norm) return false;

  if (
    raw.includes('commercial') ||
    raw.includes('com)') ||
    raw.includes('capcom') ||
    raw.includes('procom') ||
    raw.includes('bacom') ||
    raw.includes('science') ||
    raw.includes('arts') ||
    /\bform\s*[1-5][a-z]\b/.test(raw)
  ) {
    return false;
  }

  const catalogSet = getIndustrialCatalogSet();
  if (catalogSet.has(raw) || catalogSet.has(norm)) {
    return true;
  }

  return (
    raw.includes('industrial') ||
    raw.includes('ind)') ||
    raw.includes('capind') ||
    raw.includes('proind') ||
    raw.includes('bacind') ||
    /\by[1-7]ind\b/.test(raw)
  );
}

function isYear4IndustrialClass(clsName) {
  if (!isIndustrialExamClass(clsName)) return false;
  const s = String(clsName || '').toLowerCase();
  return (
    s.includes('fourth') ||
    s.includes('form 4') ||
    s.includes('year 4') ||
    s.includes('y4ind') ||
    s.includes('f4ind') ||
    s.includes('capind')
  );
}

function isYear5IndustrialClass(clsName) {
  if (!isIndustrialExamClass(clsName)) return false;
  const s = String(clsName || '').toLowerCase();
  return (
    s.includes('fifth') ||
    s.includes('form 5') ||
    s.includes('year 5') ||
    s.includes('y5ind') ||
    s.includes('f5ind')
  );
}

function isLowerSixthIndustrialClass(clsName) {
  if (!isIndustrialExamClass(clsName)) return false;
  const s = String(clsName || '').toLowerCase();
  return (
    s.includes('lower sixth') ||
    s.includes('l6ind') ||
    s.includes('y6ind') ||
    s.includes('proind')
  );
}

function isUpperSixthIndustrialClass(clsName) {
  if (!isIndustrialExamClass(clsName)) return false;
  const s = String(clsName || '').toLowerCase();
  return (
    s.includes('upper sixth') ||
    s.includes('u6ind') ||
    s.includes('y7ind') ||
    s.includes('bacind')
  );
}

function isAdvancedIndustrialLevel(examLevel) {
  const lvl = String(examLevel || '').toLowerCase();
  return (
    lvl.includes('sixth') ||
    lvl.includes('l6ind') ||
    lvl.includes('u6ind') ||
    lvl.includes('y6ind') ||
    lvl.includes('y7ind') ||
    lvl.includes('proind') ||
    lvl.includes('bacind') ||
    lvl.includes('probatoire') ||
    lvl.includes('baccalaur') ||
    lvl.includes('advanced')
  );
}

// EXACT MINSEC Pre-Mock & Mock Grading Scale for Technical & Vocational Education (TVEE)
// TVEE Intermediate (Year 4 & Year 5): A (80-100), B (70-79.9), C (50-69.9), D (40-49.9), E (30-39.9), U (0-29.9)
// TVEE Advanced (Lower & Upper Sixth): A (80-100), B (70-79.9), C (60-69.9), D (50-59.9), E (45-49.9), O (35-44.9), F (0-34.9)
function resolveIndustrialGrade(numericVal, isAdvanced) {
  const score = Number(numericVal);
  if (Number.isNaN(score)) return '';
  if (isAdvanced) {
    if (score >= 75) return 'A';
    if (score >= 65) return 'B';
    if (score >= 55) return 'C';
    if (score >= 45) return 'D';
    if (score >= 38) return 'E';
    if (score >= 30) return 'O';
    return 'F';
  }
  if (score >= 75) return 'A';
  if (score >= 65) return 'B';
  if (score >= 50) return 'C';
  if (score >= 40) return 'D';
  if (score >= 30) return 'E';
  return 'U';
}

function checkIndustrialPassing(grade, isAdvanced) {
  if (!grade) return false;
  const g = String(grade).toUpperCase().trim();
  if (isAdvanced) return ['A', 'B', 'C', 'D', 'E'].includes(g);
  return ['A', 'B', 'C'].includes(g);
}

const GRADE_QUALITY_ORDER = {
  A: 7,
  B: 6,
  C: 5,
  D: 4,
  E: 3,
  O: 2,
  U: 1,
  F: 0
};

export default function TechnicalMock({
  schoolId,
  userId,
  schoolDetails = {},
  studentsList,
  canEnterMarks = true,
  onClose
}) {
  // Default to PRE_MOCK so teacher & admin Pre-Mock ledgers align immediately
  const [examType, setExamType] = useState('PRE_MOCK'); // 'PRE_MOCK' or 'MOCK'
  const [examLevel, setExamLevel] = useState('');
  const [selectedTrade, setSelectedTrade] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIds, setHighlightedIds] = useState([]);
  const [viewMode, setViewMode] = useState('compiled'); // 'compiled' or 'grid'
  const [pdfPaperSize, setPdfPaperSize] = useState('a4'); // 'a4' | 'a3'
  const [showMinsecPreview, setShowMinsecPreview] = useState(false);
  const [showBroadMarksheetPreview, setShowBroadMarksheetPreview] = useState(false);
  const [isExportingIndustrialBroadSheet, setIsExportingIndustrialBroadSheet] = useState(false);

  const [dbStudents, setDbStudents] = useState([]);
  const [coeffRows, setCoeffRows] = useState([]);
  const [marksData, setMarksData] = useState({});
  const [draftInputs, setDraftInputs] = useState({});
  const [tenantDetails, setTenantDetails] = useState(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState('synced'); // 'synced' | 'saving' | 'queued'
  const [lastSaveError, setLastSaveError] = useState('');

  const saveTimersRef = useRef({});
  const gridScrollRef = useRef(null);
  const compiledScrollRef = useRef(null);
  const sessionRestoredRef = useRef(false);
  const pendingScrollRestoreRef = useRef(null);

  const currentAcademicYear = useMemo(() => getCurrentAcademicYear(), []);
  const sectionName = 'Technical Industrial';
  const dbSectionCandidates = useMemo(
    () => ['Technical Industrial', 'Technical Industrial (IND)'],
    []
  );

  // Strict multi-tenant school identifier resolution
  const requestedSchoolIds = useMemo(() => {
    const list = [];
    const pushId = (v) => {
      if (v && typeof v === 'string' && v.trim() && !list.includes(v.trim())) {
        list.push(v.trim());
      }
    };
    pushId(schoolId);
    pushId(schoolDetails?.school_id);
    pushId(schoolDetails?.id);
    if (Array.isArray(studentsList) && studentsList.length > 0 && studentsList[0]?.school_id) {
      pushId(studentsList[0].school_id);
    }
    if (typeof window !== 'undefined') {
      pushId(window.localStorage.getItem('active_school_id'));
      pushId(window.localStorage.getItem('school_id'));
      pushId(window.localStorage.getItem('user_school_id'));
    }
    return list;
  }, [schoolId, schoolDetails, studentsList]);

  const allowedTenantIds = useMemo(() => {
    const set = new Set();
    requestedSchoolIds.forEach((id) => set.add(id));
    if (tenantDetails?.id) set.add(String(tenantDetails.id));
    if (tenantDetails?.school_id) set.add(String(tenantDetails.school_id));
    if (schoolDetails?.id) set.add(String(schoolDetails.id));
    if (schoolDetails?.school_id) set.add(String(schoolDetails.school_id));
    return Array.from(set);
  }, [requestedSchoolIds, tenantDetails, schoolDetails]);

  const effectiveSchoolId = useMemo(() => {
    return (
      (tenantDetails?.school_id && String(tenantDetails.school_id)) ||
      (schoolDetails?.school_id && String(schoolDetails.school_id)) ||
      (schoolId && String(schoolId)) ||
      (tenantDetails?.id && String(tenantDetails.id)) ||
      (schoolDetails?.id && String(schoolDetails.id)) ||
      requestedSchoolIds[0] ||
      ''
    );
  }, [tenantDetails, schoolDetails, schoolId, requestedSchoolIds]);

  useEffect(() => {
    if (!effectiveSchoolId) return;
    const tenantCacheKey = `cl_techind_v4_tenant_${effectiveSchoolId}`;
    const cachedTenant = readLocalJson(tenantCacheKey, null);
    if (cachedTenant && !tenantDetails) {
      setTenantDetails(cachedTenant);
    }
  }, [effectiveSchoolId, tenantDetails]);

  // Fetch exact tenant row from `school_details`
  useEffect(() => {
    let active = true;
    async function loadCurrentTenantDetails() {
      let lookupIds = [...requestedSchoolIds];

      if (lookupIds.length === 0) {
        try {
          const { data: authData } = await supabase.auth.getUser();
          const uid = userId || authData?.user?.id;
          if (uid) {
            const { data: prof } = await supabase
              .from('profiles')
              .select('school_id')
              .eq('id', uid)
              .maybeSingle();
            if (prof?.school_id) {
              lookupIds.push(String(prof.school_id));
            }
          }
        } catch (_) {
          // Offline fallback
        }
      }

      if (lookupIds.length === 0) return;

      for (const candidateId of lookupIds) {
        try {
          const { data: bySchoolId } = await supabase
            .from('school_details')
            .select('id, school_id, name')
            .eq('school_id', candidateId)
            .maybeSingle();

          if (!active) return;
          if (bySchoolId) {
            setTenantDetails(bySchoolId);
            writeLocalJson(`cl_techind_v4_tenant_${bySchoolId.school_id || bySchoolId.id}`, bySchoolId);
            return;
          }

          const { data: byRowId } = await supabase
            .from('school_details')
            .select('id, school_id, name')
            .eq('id', candidateId)
            .maybeSingle();

          if (!active) return;
          if (byRowId) {
            setTenantDetails(byRowId);
            writeLocalJson(`cl_techind_v4_tenant_${byRowId.school_id || byRowId.id}`, byRowId);
            return;
          }
        } catch (_) {
          // Offline fallback
        }
      }
    }

    loadCurrentTenantDetails();
    return () => {
      active = false;
    };
  }, [requestedSchoolIds, userId]);

 const [idbSchoolName, setIdbSchoolName] = useState('');

  useEffect(() => {
    if (!effectiveSchoolId) return;
    let active = true;
    const schoolNameKey = `cl_techind_v4_school_name_${effectiveSchoolId}`;

    (async () => {
      const cachedName = await idbGet(schoolNameKey);
      if (!active) return;
      if (typeof cachedName === 'string' && cachedName.trim()) {
        setIdbSchoolName(cachedName.trim());
      } else {
        setIdbSchoolName('');
      }
    })();

    return () => {
      active = false;
    };
  }, [effectiveSchoolId]);

  const resolvedSupabaseSchoolName = useMemo(() => {
    const fromTenant = String(tenantDetails?.name || '').trim();
    if (fromTenant) return fromTenant;

    const fromProp = String(
      schoolDetails?.name || schoolDetails?.school_name || ''
    ).trim();
    if (fromProp) return fromProp;

    return '';
  }, [tenantDetails, schoolDetails]);

  useEffect(() => {
    if (!effectiveSchoolId || !resolvedSupabaseSchoolName) return;
    const schoolNameKey = `cl_techind_v4_school_name_${effectiveSchoolId}`;
    setIdbSchoolName(resolvedSupabaseSchoolName);
    idbSet(schoolNameKey, resolvedSupabaseSchoolName);
  }, [effectiveSchoolId, resolvedSupabaseSchoolName]);

  const schoolDisplayName = useMemo(() => {
    if (resolvedSupabaseSchoolName) return resolvedSupabaseSchoolName;
    if (idbSchoolName) return idbSchoolName;
    return 'Technical Examination Board';
  }, [resolvedSupabaseSchoolName, idbSchoolName]);

  // Build class level options strictly from TECHNICAL_INDUSTRIAL_CATALOG (NEVER Commercial or Grammar)
  const levelOptions = useMemo(() => {
    const catalog = Array.isArray(TECHNICAL_INDUSTRIAL_CATALOG)
      ? TECHNICAL_INDUSTRIAL_CATALOG
      : [];

    const year4Cls = catalog.find(isYear4IndustrialClass);
    const year5Cls = catalog.find(isYear5IndustrialClass);
    const lowerSixthCls = catalog.find(isLowerSixthIndustrialClass);
    const upperSixthCls = catalog.find(isUpperSixthIndustrialClass);

    const options = [];

    if (year4Cls) {
      options.push({
        value: year4Cls,
        label: `${year4Cls} — TVEE Intermediate (Year 4)`,
        matchClasses: [year4Cls],
        matchPredicate: isYear4IndustrialClass
      });
    }

    if (year5Cls) {
      options.push({
        value: year5Cls,
        label: `${year5Cls} — TVEE Intermediate (Year 5)`,
        matchClasses: [year5Cls],
        matchPredicate: isYear5IndustrialClass
      });
    }

    if (year4Cls && year5Cls) {
      options.push({
        value: 'COMBINED_F4_F5_IND',
        label: `${year4Cls} & ${year5Cls} — TVEE Intermediate Combined`,
        matchClasses: [year4Cls, year5Cls],
        matchPredicate: (c) => isYear4IndustrialClass(c) || isYear5IndustrialClass(c)
      });
    }

    if (lowerSixthCls) {
      options.push({
        value: lowerSixthCls,
        label: `${lowerSixthCls} — TVEE Advanced (Lower Sixth)`,
        matchClasses: [lowerSixthCls],
        matchPredicate: isLowerSixthIndustrialClass
      });
    }

    if (upperSixthCls) {
      options.push({
        value: upperSixthCls,
        label: `${upperSixthCls} — TVEE Advanced (Upper Sixth)`,
        matchClasses: [upperSixthCls],
        matchPredicate: isUpperSixthIndustrialClass
      });
    }

    if (options.length === 0 && catalog.length > 0) {
      catalog.forEach((cls) => {
        options.push({
          value: cls,
          label: cls,
          matchClasses: [cls]
        });
      });
    }

    return options;
  }, []);

  // Restore last reading state (examType, examLevel, selectedTrade, viewMode, pdfPaperSize, scroll position)
  useEffect(() => {
    if (!effectiveSchoolId || levelOptions.length === 0 || sessionRestoredRef.current) return;
    sessionRestoredRef.current = true;

    const sessionKey = `cl_techind_v4_session_${effectiveSchoolId}`;
    const saved = readLocalJson(sessionKey, null);

    if (saved && typeof saved === 'object') {
      if (saved.examType === 'PRE_MOCK' || saved.examType === 'MOCK') {
        setExamType(saved.examType);
      }
      if (saved.examLevel && levelOptions.some((o) => o.value === saved.examLevel)) {
        setExamLevel(saved.examLevel);
      } else {
        setExamLevel(levelOptions[0].value);
      }
      if (typeof saved.selectedTrade === 'string' && saved.selectedTrade) {
        setSelectedTrade(saved.selectedTrade);
      }
      if (saved.viewMode === 'compiled' || saved.viewMode === 'grid') {
        setViewMode(saved.viewMode);
      }
      if (saved.pdfPaperSize === 'a4' || saved.pdfPaperSize === 'a3') {
        setPdfPaperSize(saved.pdfPaperSize);
      }
      if (typeof saved.searchQuery === 'string') {
        setSearchQuery(saved.searchQuery);
      }
      pendingScrollRestoreRef.current = {
        compiledTop: Number(saved.compiledTop) || 0,
        gridTop: Number(saved.gridTop) || 0,
        gridLeft: Number(saved.gridLeft) || 0,
        windowY: Number(saved.windowY) || 0
      };
    } else {
      setExamLevel(levelOptions[0].value);
    }
  }, [effectiveSchoolId, levelOptions]);

  useEffect(() => {
    if (levelOptions.length === 0) return;
    const stillValid = levelOptions.some((o) => o.value === examLevel);
    if (!examLevel || !stillValid) {
      setExamLevel(levelOptions[0].value);
    }
  }, [examLevel, levelOptions]);

  const persistReadingSession = useCallback(
    (overrideScroll = null) => {
      if (!effectiveSchoolId || !sessionRestoredRef.current) return;
      const sessionKey = `cl_techind_v4_session_${effectiveSchoolId}`;
      const existing = readLocalJson(sessionKey, {});
      const payload = {
        ...existing,
        examType,
        examLevel,
        selectedTrade,
        viewMode,
        pdfPaperSize,
        searchQuery,
        compiledTop:
          overrideScroll?.compiledTop ??
          compiledScrollRef.current?.scrollTop ??
          existing.compiledTop ??
          0,
        gridTop:
          overrideScroll?.gridTop ??
          gridScrollRef.current?.scrollTop ??
          existing.gridTop ??
          0,
        gridLeft:
          overrideScroll?.gridLeft ??
          gridScrollRef.current?.scrollLeft ??
          existing.gridLeft ??
          0,
        windowY:
          overrideScroll?.windowY ??
          (typeof window !== 'undefined' ? window.scrollY : existing.windowY ?? 0),
        updatedAt: Date.now()
      };
      writeLocalJson(sessionKey, payload);
      idbSet(sessionKey, payload);
    },
    [effectiveSchoolId, examType, examLevel, selectedTrade, viewMode, pdfPaperSize, searchQuery]
  );

  useEffect(() => {
    persistReadingSession();
  }, [persistReadingSession]);

  // Restore saved table & page scroll position once data renders
  useEffect(() => {
    const target = pendingScrollRestoreRef.current;
    if (!target) return;
    const timer = setTimeout(() => {
      if (compiledScrollRef.current && target.compiledTop > 0) {
        compiledScrollRef.current.scrollTop = target.compiledTop;
      }
      if (gridScrollRef.current) {
        if (target.gridTop > 0) gridScrollRef.current.scrollTop = target.gridTop;
        if (target.gridLeft > 0) gridScrollRef.current.scrollLeft = target.gridLeft;
      }
      if (typeof window !== 'undefined' && target.windowY > 0) {
        window.scrollTo({ top: target.windowY, behavior: 'auto' });
      }
      pendingScrollRestoreRef.current = null;
    }, 120);
    return () => clearTimeout(timer);
  }, [dbStudents, marksData, viewMode, examLevel]);

  const activeLevelOption = useMemo(() => {
    return levelOptions.find((o) => o.value === examLevel) || levelOptions[0] || null;
  }, [levelOptions, examLevel]);

  const isAdvanced = useMemo(
    () => isAdvancedIndustrialLevel(activeLevelOption?.label || examLevel),
    [activeLevelOption, examLevel]
  );

  useEffect(() => {
    setDraftInputs({});
  }, [examType, examLevel]);

  const toggleHighlightStudent = useCallback((studentId) => {
    setHighlightedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  }, []);

  const clearHighlights = useCallback(() => {
    setHighlightedIds([]);
  }, []);

  const handleTableWheel = useCallback((e) => {
    const container = gridScrollRef.current;
    if (!container) return;
    if (e.shiftKey && Math.abs(e.deltaY) > 0) {
      e.preventDefault();
      container.scrollLeft += e.deltaY;
    }
  }, []);

  const panTableHorizontally = useCallback((deltaPx) => {
    const container = gridScrollRef.current;
    if (!container) return;
    container.scrollBy({ left: deltaPx, behavior: 'smooth' });
  }, []);

  // 1. Offline-First Hydration scoped strictly to `effectiveSchoolId`
  useEffect(() => {
    if (!effectiveSchoolId) return;
    let active = true;

    const stuCacheKey = `cl_techind_v4_students_${effectiveSchoolId}`;
    const coeffCacheKey = `cl_techind_v4_coeffs_${effectiveSchoolId}`;
    const marksCacheKey = `cl_techind_v4_marks_${effectiveSchoolId}_${currentAcademicYear}_${examType}`;
    const hlCacheKey = `cl_techind_v4_highlights_${effectiveSchoolId}`;
    const queueKey = `cl_techind_v4_pending_queue_${effectiveSchoolId}`;

    const localStu = readLocalJson(stuCacheKey, null);
    setDbStudents(Array.isArray(localStu) ? localStu : []);

    const localCoeff = readLocalJson(coeffCacheKey, null);
    setCoeffRows(Array.isArray(localCoeff) ? localCoeff : []);

    const localMarks = readLocalJson(marksCacheKey, null);
    setMarksData(localMarks && typeof localMarks === 'object' ? localMarks : {});

    const localHl = readLocalJson(hlCacheKey, null);
    if (Array.isArray(localHl)) {
      setHighlightedIds(localHl);
    }

    const pendingQueue = readLocalJson(queueKey, []);
    if (Array.isArray(pendingQueue) && pendingQueue.length > 0) {
      setSyncStatus('queued');
    }

    (async () => {
      const [idbStu, idbCoeff, idbMarks, idbHl] = await Promise.all([
        idbGet(stuCacheKey),
        idbGet(coeffCacheKey),
        idbGet(marksCacheKey),
        idbGet(hlCacheKey)
      ]);
      if (!active) return;

      if (Array.isArray(idbStu) && idbStu.length > 0 && (!localStu || localStu.length === 0)) {
        setDbStudents(idbStu);
      }
      if (Array.isArray(idbCoeff) && idbCoeff.length > 0 && (!localCoeff || localCoeff.length === 0)) {
        setCoeffRows(idbCoeff);
      }
      if (idbMarks && typeof idbMarks === 'object' && (!localMarks || Object.keys(localMarks).length === 0)) {
        setMarksData(idbMarks);
      }
      if (Array.isArray(idbHl) && !localHl) {
        setHighlightedIds(idbHl);
      }
    })();

    return () => {
      active = false;
    };
  }, [effectiveSchoolId, currentAcademicYear, examType]);

  useEffect(() => {
    if (!effectiveSchoolId) return;
    const hlCacheKey = `cl_techind_v4_highlights_${effectiveSchoolId}`;
    writeLocalJson(hlCacheKey, highlightedIds);
    idbSet(hlCacheKey, highlightedIds);
  }, [effectiveSchoolId, highlightedIds]);

  // 2. Fetch Students & Allocated Subjects strictly filtered by active tenant `school_id`
  useEffect(() => {
    if (!effectiveSchoolId || allowedTenantIds.length === 0) return;
    let active = true;

    async function syncSchoolRecords() {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      try {
        await supabase.rpc('set_active_school', { school_id: effectiveSchoolId });
      } catch (_) {
        // Optional database RPC
      }

      try {
        const tenantIdSet = new Set(allowedTenantIds);
        const propStudentsValid =
          Array.isArray(studentsList) &&
          studentsList.length > 0 &&
          studentsList.every((s) => s.school_id && tenantIdSet.has(String(s.school_id)));

        const [stuRes, coeffRes] = await Promise.all([
          propStudentsValid
            ? Promise.resolve({ data: studentsList, error: null })
            : supabase
                .from('students')
                .select('*')
                .in('school_id', allowedTenantIds),
          supabase
            .from('class_coefficients')
            .select('*')
            .in('section', dbSectionCandidates)
            .in('school_id', allowedTenantIds)
        ]);

        if (!active) return;

        if (!stuRes.error && Array.isArray(stuRes.data)) {
          const uniqueMap = new Map();
          stuRes.data.forEach((s) => {
            if (!s.school_id || !tenantIdSet.has(String(s.school_id))) return;
            if (s.id && !uniqueMap.has(String(s.id))) {
              uniqueMap.set(String(s.id), s);
            }
          });
          const cleanStudents = Array.from(uniqueMap.values());
          setDbStudents(cleanStudents);
          const stuCacheKey = `cl_techind_v4_students_${effectiveSchoolId}`;
          writeLocalJson(stuCacheKey, cleanStudents);
          idbSet(stuCacheKey, cleanStudents);
        }

        if (!coeffRes.error && Array.isArray(coeffRes.data)) {
          const cleanCoeffs = coeffRes.data.filter(
            (c) => c.school_id && tenantIdSet.has(String(c.school_id))
          );
          setCoeffRows(cleanCoeffs);
          const coeffCacheKey = `cl_techind_v4_coeffs_${effectiveSchoolId}`;
          writeLocalJson(coeffCacheKey, cleanCoeffs);
          idbSet(coeffCacheKey, cleanCoeffs);
        }
      } catch (err) {
        console.warn('Offline fallback active for Industrial students/coefficients:', err);
      }
    }

    syncSchoolRecords();
    return () => {
      active = false;
    };
  }, [effectiveSchoolId, allowedTenantIds, studentsList, dbSectionCandidates]);

  const enqueueOfflineMark = useCallback(
    async (payload) => {
      if (!effectiveSchoolId) return;
      const queueKey = `cl_techind_v4_pending_queue_${effectiveSchoolId}`;
      const existingQueue = readLocalJson(queueKey, []);
      const filteredQueue = (Array.isArray(existingQueue) ? existingQueue : []).filter(
        (item) =>
          !(
            item.student_id === payload.student_id &&
            item.subject_name === payload.subject_name &&
            item.exam_type === payload.exam_type &&
            item.academic_year === payload.academic_year
          )
      );
      filteredQueue.push(payload);
      writeLocalJson(queueKey, filteredQueue);
      await idbSet(queueKey, filteredQueue);
    },
    [effectiveSchoolId]
  );

  // Core writer on `mockmarks`: native `.upsert()` + verified `.delete()`
  const writeSingleMarkToDatabase = useCallback(async (payload, marksCacheKey) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, error: 'Device is offline — stored in local queue' };
    }

    try {
      if (payload._delete) {
        const { data: deletedRows, error: delErr } = await supabase
          .from('mockmarks')
          .delete()
          .eq('school_id', payload.school_id)
          .eq('student_id', payload.student_id)
          .eq('subject_name', payload.subject_name)
          .eq('exam_type', payload.exam_type)
          .eq('academic_year', payload.academic_year)
          .select('id');

        if (delErr) {
          throw new Error(delErr.message);
        }

        if (!deletedRows || deletedRows.length === 0) {
          const { data: checkRows } = await supabase
            .from('mockmarks')
            .select('id')
            .eq('school_id', payload.school_id)
            .eq('student_id', payload.student_id)
            .eq('subject_name', payload.subject_name)
            .eq('exam_type', payload.exam_type)
            .eq('academic_year', payload.academic_year);

          if (Array.isArray(checkRows) && checkRows.length > 0) {
            throw new Error(
              'Supabase RLS blocked DELETE on mockmarks. Ensure DELETE policy is enabled.'
            );
          }
        }

        setMarksData((prev) => {
          const next = { ...prev };
          delete next[`${payload.student_id}_${payload.subject_name}`];
          writeLocalJson(marksCacheKey, next);
          idbSet(marksCacheKey, next);
          return next;
        });

        return { ok: true, error: '' };
      }

      const conflictTarget = 'school_id,student_id,subject_name,exam_type,academic_year';
      let savedRow = null;

      const { data: upsertData, error: upsertErr } = await supabase
        .from('mockmarks')
        .upsert(payload, { onConflict: conflictTarget })
        .select()
        .single();

      if (upsertErr) {
        if (upsertErr.message && upsertErr.message.includes('updated_by')) {
          const { updated_by, ...noUserPayload } = payload;
          const { data: retryData, error: retryErr } = await supabase
            .from('mockmarks')
            .upsert(noUserPayload, { onConflict: conflictTarget })
            .select()
            .single();
          if (retryErr) throw new Error(retryErr.message);
          savedRow = retryData;
        } else {
          throw new Error(upsertErr.message);
        }
      } else {
        savedRow = upsertData;
      }

      if (savedRow) {
        setMarksData((prev) => {
          const next = {
            ...prev,
            [`${payload.student_id}_${payload.subject_name}`]: savedRow
          };
          writeLocalJson(marksCacheKey, next);
          idbSet(marksCacheKey, next);
          return next;
        });
      }

      return { ok: true, error: '' };
    } catch (err) {
      return {
        ok: false,
        error: err?.message || 'Offline — saved locally until connection returns'
      };
    }
  }, []);

  const flushPendingQueue = useCallback(async () => {
    if (!effectiveSchoolId) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('queued');
      return;
    }

    const queueKey = `cl_techind_v4_pending_queue_${effectiveSchoolId}`;
    let queue = readLocalJson(queueKey, null);
    if (!Array.isArray(queue)) {
      queue = await idbGet(queueKey);
    }
    if (!Array.isArray(queue) || queue.length === 0) {
      setSyncStatus('synced');
      setLastSaveError('');
      return;
    }

    setSyncStatus('saving');

    try {
      await supabase.rpc('set_active_school', { school_id: effectiveSchoolId });
    } catch (_) {
      // Optional database RPC
    }

    const remaining = [];
    for (const rawItem of queue) {
      const normalizedItem = {
        ...rawItem,
        school_id: effectiveSchoolId
      };
      const cacheKey = `cl_techind_v4_marks_${effectiveSchoolId}_${normalizedItem.academic_year}_${normalizedItem.exam_type}`;
      const res = await writeSingleMarkToDatabase(normalizedItem, cacheKey);
      if (!res.ok) {
        remaining.push(normalizedItem);
      }
    }

    writeLocalJson(queueKey, remaining);
    await idbSet(queueKey, remaining);
    if (remaining.length === 0) {
      setSyncStatus('synced');
      setLastSaveError('');
    } else {
      setSyncStatus('queued');
    }
  }, [effectiveSchoolId, writeSingleMarkToDatabase]);

  // Automatic Online / Offline Listener
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      setIsOnline(true);
      flushPendingQueue();
    };

    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('queued');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushPendingQueue]);

  // 3. Fetch & Realtime Sync on `mockmarks` (normalizing grade letters to exact MINSEC boundaries)
  const fetchLatestMockMarks = useCallback(async () => {
    if (!effectiveSchoolId) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('queued');
      return;
    }

    const marksCacheKey = `cl_techind_v4_marks_${effectiveSchoolId}_${currentAcademicYear}_${examType}`;

    try {
      await supabase.rpc('set_active_school', { school_id: effectiveSchoolId });
    } catch (_) {
      // Optional database RPC
    }

    try {
      const { data, error } = await supabase
        .from('mockmarks')
        .select('*')
        .eq('school_id', effectiveSchoolId)
        .in('section', dbSectionCandidates)
        .eq('exam_type', examType)
        .eq('academic_year', currentAcademicYear);

      if (error) {
        setLastSaveError(error.message);
        return;
      }

      if (Array.isArray(data)) {
        const map = {};
        data.forEach((row) => {
          if (
            row.student_id &&
            row.subject_name &&
            row.mark_100 !== null &&
            row.mark_100 !== undefined &&
            row.mark_100 !== ''
          ) {
            const rowIsAdv = isAdvancedIndustrialLevel(row.classLevel || examLevel);
            const minsecGrade = resolveIndustrialGrade(Number(row.mark_100), rowIsAdv);
            map[`${row.student_id}_${row.subject_name}`] = {
              ...row,
              letter_grade: minsecGrade || row.letter_grade
            };
          }
        });

        const queueKey = `cl_techind_v4_pending_queue_${effectiveSchoolId}`;
        const pendingQueue = readLocalJson(queueKey, []);
        if (Array.isArray(pendingQueue)) {
          pendingQueue.forEach((item) => {
            if (item.exam_type === examType && item.academic_year === currentAcademicYear) {
              const k = `${item.student_id}_${item.subject_name}`;
              if (item._delete) {
                delete map[k];
              } else {
                map[k] = item;
              }
            }
          });
        }

        setMarksData(map);
        writeLocalJson(marksCacheKey, map);
        idbSet(marksCacheKey, map);
        await flushPendingQueue();
      }
    } catch (err) {
      console.warn('Using cached Industrial mockmarks offline:', err);
    }
  }, [effectiveSchoolId, currentAcademicYear, examType, dbSectionCandidates, examLevel, flushPendingQueue]);

  useEffect(() => {
    if (!effectiveSchoolId) return;
    const marksCacheKey = `cl_techind_v4_marks_${effectiveSchoolId}_${currentAcademicYear}_${examType}`;

    fetchLatestMockMarks();

    const channel = supabase
      .channel(`mockmarks_techind_v4_${effectiveSchoolId}_${examType}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'mockmarks',
          filter: `school_id=eq.${effectiveSchoolId}`
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldRow = payload.old;
            if (oldRow?.student_id && oldRow?.subject_name) {
              setMarksData((prev) => {
                const next = { ...prev };
                delete next[`${oldRow.student_id}_${oldRow.subject_name}`];
                writeLocalJson(marksCacheKey, next);
                idbSet(marksCacheKey, next);
                return next;
              });
            }
            return;
          }

          const row = payload.new;
          if (!row || !dbSectionCandidates.includes(row.section) || row.exam_type !== examType) {
            return;
          }
          if (row.academic_year && row.academic_year !== currentAcademicYear) return;

          setMarksData((prev) => {
            const next = { ...prev };
            if (row.mark_100 === null || row.mark_100 === undefined || row.mark_100 === '') {
              delete next[`${row.student_id}_${row.subject_name}`];
            } else {
              const rowIsAdv = isAdvancedIndustrialLevel(row.classLevel || examLevel);
              next[`${row.student_id}_${row.subject_name}`] = {
                ...row,
                letter_grade: resolveIndustrialGrade(Number(row.mark_100), rowIsAdv)
              };
            }
            writeLocalJson(marksCacheKey, next);
            idbSet(marksCacheKey, next);
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [
    effectiveSchoolId,
    currentAcademicYear,
    examType,
    dbSectionCandidates,
    examLevel,
    fetchLatestMockMarks
  ]);

  const persistMarkToDatabase = useCallback(
    async (student, subjectName, numericVal) => {
      if (!canEnterMarks || !effectiveSchoolId) return;

      const marksCacheKey = `cl_techind_v4_marks_${effectiveSchoolId}_${currentAcademicYear}_${examType}`;

      if (numericVal === '' || numericVal === undefined || numericVal === null) {
        setSyncStatus('saving');
        setLastSaveError('');

        const deletePayload = {
          _delete: true,
          school_id: effectiveSchoolId,
          academic_year: currentAcademicYear,
          exam_type: examType,
          student_id: student.id,
          subject_name: subjectName
        };

        const res = await writeSingleMarkToDatabase(deletePayload, marksCacheKey);
        if (res.ok) {
          setSyncStatus('synced');
          setLastSaveError('');
        } else {
          await enqueueOfflineMark(deletePayload);
          setSyncStatus('queued');
          setLastSaveError(isOnline ? res.error : '');
        }
        return;
      }

      if (Number.isNaN(Number(numericVal))) return;

      const cleanScore = Math.min(100, Math.max(0, Number(numericVal)));
      const grade = resolveIndustrialGrade(cleanScore, isAdvanced);
      const classLvl =
        student.classLevel ||
        student.class_name ||
        activeLevelOption?.matchClasses?.[0] ||
        examLevel;
      const tradeVal = normalizeTrade(student.trades_series || student.series) || null;
      const matriculeVal = student.unique_code || student.matricule || '';

      setSyncStatus('saving');
      setLastSaveError('');

      let validUpdatedBy = userId || null;
      if (isOnline) {
        try {
          await supabase.rpc('set_active_school', { school_id: effectiveSchoolId });
        } catch (_) {
          // Optional database RPC
        }

        try {
          const { data: authData } = await supabase.auth.getUser();
          if (authData?.user?.id) {
            validUpdatedBy = authData.user.id;
          }
        } catch (_) {
          // Keep passed userId
        }
      }

      const payload = {
        school_id: effectiveSchoolId,
        academic_year: currentAcademicYear,
        exam_type: examType,
        section: sectionName,
        classLevel: classLvl,
        student_id: student.id,
        matricule: matriculeVal,
        subject_name: subjectName,
        trades_series: tradeVal,
        mark_100: cleanScore,
        letter_grade: grade,
        updated_by: validUpdatedBy,
        updated_at: new Date().toISOString()
      };

      const res = await writeSingleMarkToDatabase(payload, marksCacheKey);
      if (res.ok) {
        setSyncStatus('synced');
        setLastSaveError('');
        await flushPendingQueue();
      } else {
        await enqueueOfflineMark(payload);
        setSyncStatus('queued');
        setLastSaveError(isOnline ? res.error : '');
      }
    },
    [
      canEnterMarks,
      effectiveSchoolId,
      isAdvanced,
      activeLevelOption,
      examLevel,
      currentAcademicYear,
      examType,
      userId,
      isOnline,
      writeSingleMarkToDatabase,
      flushPendingQueue,
      enqueueOfflineMark
    ]
  );

  const handleScoreChange = useCallback(
    (student, subjectName, rawValue) => {
      if (!canEnterMarks || !effectiveSchoolId) return;

      const strVal = String(rawValue ?? '');
      if (strVal !== '' && !/^\d*\.?\d*$/.test(strVal)) {
        return;
      }

      const key = `${student.id}_${subjectName}`;
      const marksCacheKey = `cl_techind_v4_marks_${effectiveSchoolId}_${currentAcademicYear}_${examType}`;

      if (saveTimersRef.current[key]) {
        clearTimeout(saveTimersRef.current[key]);
      }

      if (strVal.trim() === '') {
        setDraftInputs((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });

        setMarksData((prev) => {
          const next = { ...prev };
          delete next[key];
          writeLocalJson(marksCacheKey, next);
          idbSet(marksCacheKey, next);
          return next;
        });

        saveTimersRef.current[key] = setTimeout(() => {
          persistMarkToDatabase(student, subjectName, '');
        }, 200);
        return;
      }

      setDraftInputs((prev) => ({ ...prev, [key]: strVal }));

      const parsed = Number(strVal);
      if (Number.isNaN(parsed)) return;

      const numericVal = Math.min(100, Math.max(0, parsed));
      if (parsed > 100) {
        setDraftInputs((prev) => ({ ...prev, [key]: '100' }));
      }

      const grade = resolveIndustrialGrade(numericVal, isAdvanced);

      setMarksData((prev) => {
        const next = {
          ...prev,
          [key]: {
            ...prev[key],
            school_id: effectiveSchoolId,
            academic_year: currentAcademicYear,
            exam_type: examType,
            section: sectionName,
            classLevel:
              student.classLevel ||
              student.class_name ||
              activeLevelOption?.matchClasses?.[0] ||
              examLevel,
            student_id: student.id,
            matricule: student.unique_code || student.matricule || '',
            subject_name: subjectName,
            trades_series: normalizeTrade(student.trades_series || student.series) || null,
            mark_100: numericVal,
            letter_grade: grade
          }
        };
        writeLocalJson(marksCacheKey, next);
        idbSet(marksCacheKey, next);
        return next;
      });

      saveTimersRef.current[key] = setTimeout(() => {
        persistMarkToDatabase(student, subjectName, numericVal);
      }, 250);
    },
    [
      canEnterMarks,
      isAdvanced,
      effectiveSchoolId,
      currentAcademicYear,
      examType,
      activeLevelOption,
      examLevel,
      persistMarkToDatabase
    ]
  );

  const handleScoreBlur = useCallback(
    (student, subjectName) => {
      if (!canEnterMarks) return;
      const key = `${student.id}_${subjectName}`;
      if (saveTimersRef.current[key]) {
        clearTimeout(saveTimersRef.current[key]);
        delete saveTimersRef.current[key];
      }

      const draftVal = draftInputs[key];
      setDraftInputs((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });

      if (draftVal === undefined) {
        const rec = marksData[key];
        const currentMark =
          rec && rec.mark_100 !== null && rec.mark_100 !== undefined && rec.mark_100 !== ''
            ? rec.mark_100
            : '';
        persistMarkToDatabase(student, subjectName, currentMark);
        return;
      }

      const trimmed = String(draftVal).trim();
      persistMarkToDatabase(student, subjectName, trimmed === '' ? '' : Number(trimmed));
    },
    [canEnterMarks, draftInputs, marksData, persistMarkToDatabase]
  );

  useEffect(() => {
    const timers = saveTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => clearTimeout(t));
    };
  }, []);

  // Strict multi-tenant + Technical Industrial section student isolation
  const sourceStudents = useMemo(() => {
    const tenantIdSet = new Set(allowedTenantIds);
    if (tenantIdSet.size === 0) return [];

    const rawList =
      Array.isArray(dbStudents) && dbStudents.length > 0
        ? dbStudents
        : Array.isArray(studentsList)
        ? studentsList
        : [];

    if (rawList.length === 0) return [];

    const seenIds = new Set();
    const seenKeys = new Set();
    const result = [];

    for (const s of rawList) {
      if (!s) continue;
      if (!s.school_id || !tenantIdSet.has(String(s.school_id))) continue;

      const rawCls = s.classLevel || s.class_level || s.class_name || s.class || '';
      if (!isIndustrialExamClass(rawCls)) continue;

      const idKey = s.id ? String(s.id) : '';
      if (idKey) {
        if (seenIds.has(idKey)) continue;
        seenIds.add(idKey);
      }

      const normName = String(s.fullName || s.full_name || s.name || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      const normCls = normalizeClassName(rawCls);
      const codeKey = String(s.unique_code || s.matricule || '').trim().toLowerCase();
      const compositeKey = codeKey
        ? `${codeKey}::${normCls}`
        : `${normName}::${normCls}`;

      if (compositeKey !== '::' && seenKeys.has(compositeKey)) continue;
      seenKeys.add(compositeKey);

      result.push(s);
    }

    return result;
  }, [studentsList, dbStudents, allowedTenantIds]);

  const matchesSelectedLevel = useCallback(
    (rawClassVal) => {
      if (!activeLevelOption) return false;
      if (!isIndustrialExamClass(rawClassVal)) return false;

      if (typeof activeLevelOption.matchPredicate === 'function') {
        return activeLevelOption.matchPredicate(rawClassVal);
      }

      const rawLower = String(rawClassVal || '').toLowerCase().trim();
      const norm = normalizeClassName(rawClassVal);
      return activeLevelOption.matchClasses.some((targetCls) => {
        const tLower = String(targetCls).toLowerCase().trim();
        const tNorm = normalizeClassName(targetCls);
        return rawLower === tLower || norm === tNorm;
      });
    },
    [activeLevelOption]
  );

  // Industrial specialties strictly from INDUSTRIAL_TRADE_SERIES + Industrial records
  const availableTrades = useMemo(() => {
    const allowedSet = new Set();
    if (Array.isArray(INDUSTRIAL_TRADE_SERIES)) {
      INDUSTRIAL_TRADE_SERIES.forEach((t) => {
        if (t) allowedSet.add(String(t).trim());
      });
    }
    coeffRows.forEach((row) => {
      if (!matchesSelectedLevel(row.classLevel || row.class_level)) return;
      const tr = normalizeTrade(row.trades_series);
      if (tr) allowedSet.add(tr);
    });
    sourceStudents.forEach((s) => {
      if (!matchesSelectedLevel(s.classLevel || s.class_level || s.class_name || s.class)) return;
      const tr = normalizeTrade(s.trades_series || s.series);
      if (tr) allowedSet.add(tr);
    });
    return Array.from(allowedSet).sort();
  }, [coeffRows, sourceStudents, matchesSelectedLevel]);

  const candidates = useMemo(() => {
    if (!Array.isArray(sourceStudents) || sourceStudents.length === 0) return [];
    const q = searchQuery.trim().toLowerCase();

    return sourceStudents
      .filter((s) => {
        const rawCls = s.classLevel || s.class_level || s.class_name || s.class || '';
        if (!matchesSelectedLevel(rawCls)) return false;

        if (selectedTrade !== 'ALL') {
          const stuTrade = normalizeTrade(s.trades_series || s.series);
          if (stuTrade.toLowerCase() !== selectedTrade.toLowerCase()) return false;
        }

        if (q) {
          const nameStr = String(s.fullName || s.full_name || s.name || '').toLowerCase();
          const codeStr = String(s.unique_code || s.matricule || s.code || '').toLowerCase();
          if (!nameStr.includes(q) && !codeStr.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const aName = String(a.fullName || a.full_name || a.name || '').toLowerCase();
        const bName = String(b.fullName || b.full_name || b.name || '').toLowerCase();
        return aName.localeCompare(bName);
      });
  }, [sourceStudents, matchesSelectedLevel, selectedTrade, searchQuery]);

  // Extract allocated subjects from school's `class_coefficients` + MINSEC TVEE code & module classification
  const { allocatedSubjects, classTradeSubjectMap, subjectMetaMap } = useMemo(() => {
    const subjectMap = new Map();
    const perClassTradeMap = new Map();
    const metaLookup = new Map();

    coeffRows.forEach((row) => {
      if (!matchesSelectedLevel(row.classLevel || row.class_level)) return;

      const rowTrade = normalizeTrade(row.trades_series);
      if (
        selectedTrade !== 'ALL' &&
        rowTrade &&
        rowTrade.toLowerCase() !== selectedTrade.toLowerCase()
      ) {
        return;
      }

      let rawSubs = row.subject_coefficients;
      if (typeof rawSubs === 'string') {
        try {
          rawSubs = JSON.parse(rawSubs);
        } catch (_) {
          rawSubs = [];
        }
      }
      if (!Array.isArray(rawSubs)) return;

      const normRowClass = normalizeClassName(row.classLevel || row.class_level);
      const tradeKey = rowTrade.toLowerCase();
      const classTradeKey = `${normRowClass}::${tradeKey}`;

      if (!perClassTradeMap.has(classTradeKey)) {
        perClassTradeMap.set(classTradeKey, new Set());
      }
      if (!perClassTradeMap.has(`*::${tradeKey}`)) {
        perClassTradeMap.set(`*::${tradeKey}`, new Set());
      }

      const exactSet = perClassTradeMap.get(classTradeKey);
      const tradeFallbackSet = perClassTradeMap.get(`*::${tradeKey}`);

      rawSubs.forEach((item) => {
        const subName = String(
          item.name || item.subject_name || item.subject_code || ''
        ).trim();
        if (!subName) return;

        const coeffVal = Number(item.coeff ?? item.coefficient ?? 1);
        if (!Number.isNaN(coeffVal) && coeffVal <= 0) return;

        const normKey = subName.toLowerCase();
        const minsecMeta = resolveMinsecIndustrialSubjectMeta(
          subName,
          rowTrade || (selectedTrade !== 'ALL' ? selectedTrade : ''),
          isAdvanced
        );
        if (minsecMeta.moduleType === 'EXCLUDED') return;

        const minsecCode = item.code || minsecMeta.minsecCode;
        const moduleType = minsecMeta.moduleType;

        exactSet.add(subName);
        tradeFallbackSet.add(subName);

        if (!subjectMap.has(normKey)) {
          subjectMap.set(normKey, {
            id: normKey,
            name: subName,
            code: minsecCode,
            coeff: coeffVal || 1,
            moduleType
          });
        } else {
          const existing = subjectMap.get(normKey);
          existing.coeff = Math.max(existing.coeff, coeffVal || 1);
          if (moduleType === 'SPECIALTY') {
            existing.moduleType = 'SPECIALTY';
          }
        }

        metaLookup.set(`${tradeKey}::${normKey}`, {
          coeff: coeffVal || 1,
          moduleType,
          minsecCode
        });
      });
    });

    return {
      allocatedSubjects: Array.from(subjectMap.values()),
      classTradeSubjectMap: perClassTradeMap,
      subjectMetaMap: metaLookup
    };
  }, [coeffRows, matchesSelectedLevel, selectedTrade, isAdvanced]);

  const isSubjectAllocatedToStudent = useCallback(
    (student, subjectName) => {
      const stuClass = normalizeClassName(
        student.classLevel || student.class_level || student.class_name || ''
      );
      const stuTrade = normalizeTrade(student.trades_series || student.series).toLowerCase();

      const exactSet = classTradeSubjectMap.get(`${stuClass}::${stuTrade}`);
      if (exactSet) {
        for (const s of exactSet) {
          if (s.toLowerCase() === subjectName.toLowerCase()) return true;
        }
        return false;
      }

      const tradeSet = classTradeSubjectMap.get(`*::${stuTrade}`);
      if (tradeSet) {
        for (const s of tradeSet) {
          if (s.toLowerCase() === subjectName.toLowerCase()) return true;
        }
        return false;
      }

      const defaultSet = classTradeSubjectMap.get('*::');
      if (defaultSet) {
        for (const s of defaultSet) {
          if (s.toLowerCase() === subjectName.toLowerCase()) return true;
        }
        return false;
      }

      return false;
    },
    [classTradeSubjectMap]
  );

  // Official CGCEB / MINSEC TVEE Industrial Grading & Order-of-Merit Engine
  const rankedCandidates = useMemo(() => {
    const allocatedNames = new Set(allocatedSubjects.map((s) => s.name.toLowerCase()));

    const computed = candidates.map((student) => {
      const stuTrade = normalizeTrade(student.trades_series || student.series);
      const stuTradeKey = stuTrade.toLowerCase();
      const minsecSpecialty = resolveMinsecIndustrialSpecialtyBadge(stuTrade);

      const studentMarks = Object.keys(marksData)
        .filter((k) => k.startsWith(`${student.id}_`))
        .map((k) => marksData[k])
        .filter(
          (m) =>
            m &&
            m.mark_100 !== '' &&
            m.mark_100 !== undefined &&
            m.mark_100 !== null &&
            (allocatedNames.size === 0 ||
              allocatedNames.has(String(m.subject_name || '').toLowerCase()))
        );

      const evaluatedMarks = studentMarks
        .map((m) => {
          const cleanGrade = resolveIndustrialGrade(Number(m.mark_100), isAdvanced);
          const subNorm = String(m.subject_name || '').toLowerCase();
          const fallbackMeta = resolveMinsecIndustrialSubjectMeta(
            m.subject_name,
            stuTrade,
            isAdvanced
          );
          const meta =
            subjectMetaMap.get(`${stuTradeKey}::${subNorm}`) ||
            subjectMetaMap.get(`::${subNorm}`) ||
            fallbackMeta;

          return {
            ...m,
            letter_grade: cleanGrade,
            moduleType: meta.moduleType,
            minsecCode: meta.minsecCode || fallbackMeta.minsecCode,
            coeff: meta.coeff || 1,
            isPassing: checkIndustrialPassing(cleanGrade, isAdvanced)
          };
        })
        .filter((m) => m.moduleType !== 'EXCLUDED');

      const passedSubjects = evaluatedMarks
        .filter((m) => m.isPassing)
        .sort((a, b) => {
          // Order by Grade Quality (A -> B -> C -> D -> E), then Specialty first, then raw mark
          const gDiff =
            (GRADE_QUALITY_ORDER[b.letter_grade] || 0) -
            (GRADE_QUALITY_ORDER[a.letter_grade] || 0);
          if (gDiff !== 0) return gDiff;
          if (a.moduleType === 'SPECIALTY' && b.moduleType !== 'SPECIALTY') return -1;
          if (a.moduleType !== 'SPECIALTY' && b.moduleType === 'SPECIALTY') return 1;
          return (Number(b.mark_100) || 0) - (Number(a.mark_100) || 0);
        });

      const numPassed = passedSubjects.length;
      const specialtyPassed = passedSubjects.filter((s) => s.moduleType === 'SPECIALTY').length;
      const relatedPassed = passedSubjects.filter((s) => s.moduleType === 'RELATED').length;
      const totalPassedScore = passedSubjects.reduce(
        (sum, item) => sum + (Number(item.mark_100) || 0),
        0
      );
      const gradeQualityPoints = passedSubjects.reduce(
        (sum, item) => sum + (GRADE_QUALITY_ORDER[item.letter_grade] || 0),
        0
      );

      // Official CGCEB TVEE Specialty Pass Condition:
      // Intermediate: >= 5 papers (incl. >= 2 Specialty & >= 1 Related)
      // Advanced: >= 4 papers (incl. >= 2 Specialty & >= 2 Related)
      const isPassed = isAdvanced
        ? numPassed >= 4 && specialtyPassed >= 2 && relatedPassed >= 2
        : numPassed >= 5 && specialtyPassed >= 2 && relatedPassed >= 1;

      const verdictCategory = isPassed
        ? 'PASSED_SPECIALTY'
        : numPassed > 0
        ? 'SINGLE_SUBJECTS'
        : 'FAILED';

      return {
        ...student,
        name: student.fullName || student.full_name || student.name || 'Candidate',
        matriculeDisplay: student.unique_code || student.matricule || '',
        studentClass:
          student.classLevel ||
          student.class_name ||
          activeLevelOption?.matchClasses?.[0] ||
          examLevel,
        studentTrade: stuTrade || 'General Industrial',
        minsecSpecialtyCode: minsecSpecialty.code,
        recordedCount: evaluatedMarks.length,
        passedSubjects,
        numPassed,
        specialtyPassed,
        relatedPassed,
        totalPassedScore,
        gradeQualityPoints,
        isPassed,
        verdictCategory
      };
    });

    // Official TVEE Merit Order:
    // 1. Passed Specialty first -> Single Subject Passes -> Failed
    // 2. Total Number of Papers Passed (highest downward)
    // 3. Number of Specialty Papers Passed
    // 4. Grade Quality / Total Marks on Passed Papers
    // 5. Alphabetical Candidate Name
    return computed.sort((a, b) => {
      if (a.isPassed !== b.isPassed) return a.isPassed ? -1 : 1;
      if (b.numPassed !== a.numPassed) return b.numPassed - a.numPassed;
      if (b.specialtyPassed !== a.specialtyPassed) return b.specialtyPassed - a.specialtyPassed;
      if (b.gradeQualityPoints !== a.gradeQualityPoints) {
        return b.gradeQualityPoints - a.gradeQualityPoints;
      }
      if (b.totalPassedScore !== a.totalPassedScore) {
        return b.totalPassedScore - a.totalPassedScore;
      }
      return String(a.name).localeCompare(String(b.name));
    });
  }, [
    candidates,
    marksData,
    isAdvanced,
    allocatedSubjects,
    subjectMetaMap,
    activeLevelOption,
    examLevel
  ]);

  const successfulCandidates = useMemo(
    () => rankedCandidates.filter((s) => s.isPassed),
    [rankedCandidates]
  );

  // Group strictly by Trade Specialty (mirroring official CGCEB / MINSEC TVEE publication layout)
  const groupedByTrade = useMemo(() => {
    const groups = new Map();
    rankedCandidates.forEach((stu) => {
      const key = stu.studentTrade || 'General Industrial';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(stu);
    });
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [rankedCandidates]);

  const subjectStats = useMemo(() => {
    const candidateIds = new Set(candidates.map((c) => c.id));

    return allocatedSubjects.map((subj) => {
      let sat = 0;
      let passed = 0;

      candidates.forEach((stu) => {
        const rec = marksData[`${stu.id}_${subj.name}`];
        if (
          rec &&
          rec.mark_100 !== '' &&
          rec.mark_100 !== undefined &&
          rec.mark_100 !== null &&
          candidateIds.has(stu.id)
        ) {
          sat += 1;
          const cleanGrade = resolveIndustrialGrade(Number(rec.mark_100), isAdvanced);
          if (checkIndustrialPassing(cleanGrade, isAdvanced)) {
            passed += 1;
          }
        }
      });

      const rate = sat > 0 ? ((passed / sat) * 100).toFixed(2) : '0.00';
      return {
        subject: subj.name,
        minsecCode: subj.code,
        coeff: subj.coeff,
        moduleType: subj.moduleType,
        sat,
        passed,
        rate
      };
    });
  }, [allocatedSubjects, candidates, marksData, isAdvanced]);

  const totalSat = rankedCandidates.length;
  const totalPassed = successfulCandidates.length;
  const passPercentage =
    totalSat > 0 ? ((totalPassed / totalSat) * 100).toFixed(2) : '0.00';

  const activeLevelTitle = activeLevelOption?.label || examLevel;

  // One-Click Direct Vector PDF Download (A4 & A3 compatible — no print popup)
  const handleOneClickDownloadPdf = useCallback(() => {
    const isA3 = pdfPaperSize === 'a3';
    const doc = new jsPDF({
      orientation: isA3 ? 'landscape' : 'portrait',
      unit: 'mm',
      format: isA3 ? 'a3' : 'a4'
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = isA3 ? 14 : 11;
    const examLabel = examType === 'PRE_MOCK' ? 'PRE-MOCK' : 'MOCK';
    const levelCategory = isAdvanced
      ? 'TVEE ADVANCED LEVEL (TECHNICAL INDUSTRIAL)'
      : 'TVEE INTERMEDIATE LEVEL (TECHNICAL INDUSTRIAL)';

    // Official MINSEC / CGCEB Header Banner
    doc.setFillColor(30, 27, 75); // Indigo-950
    doc.rect(margin, 10, pageWidth - margin * 2, isA3 ? 24 : 22, 'F');
    doc.setDrawColor(13, 148, 136); // Teal-600 accent line
    doc.setLineWidth(0.8);
    doc.line(margin, isA3 ? 34 : 32, pageWidth - margin, isA3 ? 34 : 32);

    doc.setTextColor(253, 230, 138); // Gold institution banner
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA3 ? 15 : 12.5);
    doc.text(String(schoolDisplayName).toUpperCase(), pageWidth / 2, 17, { align: 'center' });

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA3 ? 9 : 7.8);
    doc.text(
      `MINISTRY OF SECONDARY EDUCATION (MINSEC) — ${levelCategory} | SESSION: ${currentAcademicYear}`,
      pageWidth / 2,
      22.5,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA3 ? 11 : 9.2);
    doc.text(
      `${activeLevelTitle.toUpperCase()} — ${examLabel} RESULTS BROAD SHEET`,
      pageWidth / 2,
      28.5,
      { align: 'center' }
    );

    // Center Statistics Summary Strip
    let cursorY = isA3 ? 39 : 36.5;
    doc.setFillColor(238, 242, 255);
    doc.setDrawColor(199, 210, 254);
    doc.rect(margin, cursorY, pageWidth - margin * 2, 10, 'FD');

    doc.setTextColor(30, 27, 75);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA3 ? 9.5 : 8.2);
    const colSpan = (pageWidth - margin * 2) / 3;
    doc.text(`CANDIDATES SAT: ${totalSat}`, margin + colSpan * 0.5, cursorY + 6.3, {
      align: 'center'
    });
    doc.text(`PASSED SPECIALTY: ${totalPassed}`, margin + colSpan * 1.5, cursorY + 6.3, {
      align: 'center'
    });
    doc.text(`OVERALL % PASSED: ${passPercentage}%`, margin + colSpan * 2.5, cursorY + 6.3, {
      align: 'center'
    });

    cursorY += 14;

    // 1. Subject Performance Summary Table
    doc.setTextColor(30, 27, 75);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isA3 ? 10 : 8.8);
    doc.text('1. SUBJECT PERFORMANCE SUMMARY (% PASSED PER SUBJECT)', margin, cursorY);
    cursorY += 2.5;

    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      head: [['MINSEC Code', 'Subject Title & Module', 'Sat', 'Passed', '% Passed']],
      body:
        subjectStats.length > 0
          ? subjectStats.map((st) => [
              st.minsecCode || '—',
              `${st.subject}${
                st.moduleType === 'SPECIALTY'
                  ? ' [Core/Specialty]'
                  : st.moduleType === 'RELATED'
                  ? ' [Related]'
                  : ' [General]'
              }`,
              st.sat,
              st.passed,
              `${st.rate}%`
            ])
          : [['—', 'No allocated subjects found', '0', '0', '0.00%']],
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: isA3 ? 8.5 : 7.3,
        cellPadding: isA3 ? 2.4 : 1.8,
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
        textColor: [15, 23, 42]
      },
      headStyles: {
        fillColor: [30, 27, 75],
        textColor: [253, 230, 138],
        fontStyle: 'bold'
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: isA3 ? 28 : 21 },
        2: { halign: 'center', cellWidth: isA3 ? 18 : 13 },
        3: { halign: 'center', cellWidth: isA3 ? 20 : 15 },
        4: { halign: 'center', fontStyle: 'bold', cellWidth: isA3 ? 26 : 19 }
      }
    });

    cursorY = doc.lastAutoTable.finalY + 7;

    // 2. Specialty-by-Specialty CGCEB / MINSEC Results Sections
    groupedByTrade.forEach(([tradeName, tradeCandidates]) => {
      const badge = resolveMinsecIndustrialSpecialtyBadge(tradeName);
      const passedInTrade = tradeCandidates.filter((c) => c.isPassed);
      const singleSubjectInTrade = tradeCandidates.filter(
        (c) => !c.isPassed && c.numPassed > 0
      );
      const tradeRate =
        tradeCandidates.length > 0
          ? ((passedInTrade.length / tradeCandidates.length) * 100).toFixed(2)
          : '0.00';

      if (cursorY > pageHeight - 36) {
        doc.addPage();
        cursorY = 14;
      }

      doc.setFillColor(204, 251, 241); // Teal-100
      doc.setDrawColor(13, 148, 136);
      doc.rect(margin, cursorY, pageWidth - margin * 2, 7.5, 'FD');
      doc.setTextColor(30, 27, 75);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isA3 ? 9.5 : 8.2);
      doc.text(
        `SPECIALTY: ${tradeName.toUpperCase()} [${badge.code}] — SAT: ${tradeCandidates.length} | PASSED SPECIALTY: ${passedInTrade.length} (${tradeRate}%) | SINGLE SUBJECTS: ${singleSubjectInTrade.length}`,
        margin + 2.5,
        cursorY + 5.1
      );
      cursorY += 9;

      const buildRows = (list, statusFallback) =>
        list.map((stu, idx) => {
          const formattedSubjects =
            stu.passedSubjects.length > 0
              ? stu.passedSubjects
                  .map(
                    (sub) =>
                      `(${sub.letter_grade}) ${sub.subject_name}${
                        sub.moduleType === 'SPECIALTY' ? ' [Core]' : ''
                      }`
                  )
                  .join(', ')
              : '0 papers passed';

          return [
            idx + 1,
            stu.matriculeDisplay ? `${stu.name} (${stu.matriculeDisplay})` : stu.name,
            stu.studentClass,
            `${stu.numPassed} (${stu.specialtyPassed}C/${stu.relatedPassed}R)`,
            formattedSubjects,
            stu.isPassed
              ? 'PASSED SPECIALTY'
              : stu.numPassed > 0
              ? `SINGLE SUBJ (${stu.numPassed})`
              : statusFallback
          ];
        });

      const bodyRows = [
        ...buildRows(passedInTrade, 'PASSED SPECIALTY'),
        ...buildRows(
          tradeCandidates.filter((c) => !c.isPassed),
          'FAILED'
        )
      ];

      autoTable(doc, {
        startY: cursorY,
        margin: { left: margin, right: margin },
        head: [
          [
            'Merit',
            'Candidate Name',
            'Class',
            'Papers',
            'Passed Subjects (Grade Before Subject)',
            'MINSEC Verdict'
          ]
        ],
        body: bodyRows,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: isA3 ? 8.2 : 7.0,
          cellPadding: isA3 ? 2.2 : 1.7,
          lineColor: [203, 213, 225],
          lineWidth: 0.2,
          textColor: [15, 23, 42],
          overflow: 'linebreak'
        },
        headStyles: {
          fillColor: [224, 231, 255],
          textColor: [30, 27, 75],
          fontStyle: 'bold'
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: isA3 ? 15 : 11 },
          1: { fontStyle: 'bold', cellWidth: isA3 ? 62 : 42 },
          2: { cellWidth: isA3 ? 42 : 28 },
          3: { halign: 'center', fontStyle: 'bold', cellWidth: isA3 ? 26 : 19 },
          5: { halign: 'center', fontStyle: 'bold', cellWidth: isA3 ? 38 : 26 }
        },
        didParseCell: (hookData) => {
          if (hookData.section === 'body' && hookData.column.index === 5) {
            const val = String(hookData.cell.raw || '');
            if (val === 'PASSED SPECIALTY') {
              hookData.cell.styles.textColor = [15, 118, 110];
              hookData.cell.styles.fillColor = [240, 253, 250];
            } else if (val.startsWith('SINGLE SUBJ')) {
              hookData.cell.styles.textColor = [146, 64, 14];
              hookData.cell.styles.fillColor = [254, 252, 232];
            } else {
              hookData.cell.styles.textColor = [159, 18, 57];
            }
          }
        }
      });

      cursorY = doc.lastAutoTable.finalY + 6;
    });

    // Footer Page Numbers & Grading Scale Legend
    const totalPages = doc.internal.getNumberOfPages();
    const gradingLegend = isAdvanced
      ? 'MINSEC TVEE Advanced Scale: A(80-100) B(70-79.9) C(60-69.9) D(50-59.9) E(45-49.9) [Pass] | O(35-44.9) F(0-34.9) | Condition: >=4 Papers (>=2 Core + >=2 Rel)'
      : 'MINSEC TVEE Intermediate Scale: A(80-100) B(70-79.9) C(50-69.9) [Pass] | D(40-49.9) E(30-39.9) U(0-29.9) | Condition: >=5 Papers (>=2 Core + >=1 Rel)';

    for (let p = 1; p <= totalPages; p += 1) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(isA3 ? 7.5 : 6.4);
      doc.setTextColor(100, 116, 139);
      doc.text(gradingLegend, margin, pageHeight - 5.5);
      doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 5.5, {
        align: 'right'
      });
    }

    const safeSchool = String(schoolDisplayName || 'School')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const safeLevel = String(activeLevelOption?.value || 'Industrial')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    doc.save(
      `${safeSchool}_${safeLevel}_${examLabel}_${pdfPaperSize.toUpperCase()}_MINSEC_Industrial_Results.pdf`
    );
  }, [
    pdfPaperSize,
    examType,
    isAdvanced,
    schoolDisplayName,
    currentAcademicYear,
    activeLevelTitle,
    totalSat,
    totalPassed,
    passPercentage,
    subjectStats,
    groupedByTrade,
    activeLevelOption
  ]);
const handleOneClickSpreadsheetDownload = useCallback(() => {
    setIsExportingIndustrialBroadSheet(true);
    try {
      const pageLabel = pdfPaperSize === 'a3' ? 'A3' : 'A4';
      const headerCells = [
        '<th>#</th>',
        '<th>Candidate Name</th>',
        '<th>Matricule</th>',
        '<th>Specialty</th>',
        ...allocatedSubjects.map((s) => `<th>${s.name}</th>`),
        '<th>Passed</th>',
        '<th>Verdict</th>'
      ].join('');

      const bodyRows = rankedCandidates
        .map((stu, idx) => {
          const markCells = allocatedSubjects
            .map((subj) => {
              const rec = marksData[`${stu.id}_${subj.name}`];
              if (!rec || rec.mark_100 === '' || rec.mark_100 === undefined || rec.mark_100 === null) {
                return '<td style="text-align:center;color:#64748b;">-</td>';
              }
              const numMark = Number(rec.mark_100);
              const grade = resolveIndustrialGrade(numMark, isAdvanced);
              const passedSub = checkIndustrialPassing(grade, isAdvanced);
              const color = passedSub ? '#1d4ed8' : '#dc2626';
              return `<td style="text-align:center;font-weight:700;color:${color};">${numMark} (${grade})</td>`;
            })
            .join('');

          const verdictColor = stu.isPassed ? '#1d4ed8' : '#dc2626';
          const verdictText = stu.isPassed
            ? 'PASSED SPECIALTY'
            : stu.numPassed > 0
            ? `SUBJ (${stu.numPassed})`
            : 'FAILED';

          return `
            <tr>
              <td style="text-align:center;">${idx + 1}</td>
              <td>${stu.name || ''}</td>
              <td>${stu.matriculeDisplay || ''}</td>
              <td>${stu.minsecSpecialtyCode || stu.studentTrade || ''}</td>
              ${markCells}
              <td style="text-align:center;font-weight:700;color:${verdictColor};">${stu.numPassed}</td>
              <td style="text-align:center;font-weight:700;color:${verdictColor};">${verdictText}</td>
            </tr>
          `;
        })
        .join('');

      const html = `
        <html>
          <head><meta charset="utf-8" /></head>
          <body>
            <h3>${String(schoolDisplayName || 'School').toUpperCase()} — ${activeLevelTitle} (${pageLabel})</h3>
            <table border="1" cellspacing="0" cellpadding="6">
              <thead><tr style="background:#1e1b4b;color:#fde68a;">${headerCells}</tr></thead>
              <tbody>${bodyRows}</tbody>
            </table>
          </body>
        </html>
      `;

      const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeSchool = String(schoolDisplayName || 'School')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const safeLevel = String(activeLevelOption?.value || 'Industrial')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');

      link.href = url;
      link.setAttribute('download', `${safeSchool}_${safeLevel}_${examType}_${pageLabel}_Broad_Sheet.xls`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setTimeout(() => setIsExportingIndustrialBroadSheet(false), 300);
    }
  }, [
    pdfPaperSize,
    allocatedSubjects,
    rankedCandidates,
    marksData,
    isAdvanced,
    schoolDisplayName,
    activeLevelTitle,
    activeLevelOption,
    examType
  ]);
  const pillGroupClass =
    'inline-flex items-center gap-1 bg-slate-100 p-1 rounded-full border border-slate-200/90 shadow-inner';
  const getExecutiveToggleBtnClass = (isActive, activeTone = 'indigo') => {
    const base =
      'px-4 py-1.5 text-xs font-semibold rounded-full transition-all duration-200 ease-out cursor-pointer select-none active:scale-[0.97] focus:outline-none focus:ring-2 focus:ring-indigo-600/30';
    if (!isActive) {
      return `${base} text-slate-600 hover:text-slate-950 hover:bg-white/90`;
    }
    if (activeTone === 'teal') {
      return `${base} bg-teal-700 text-white shadow-sm`;
    }
    return `${base} bg-indigo-900 text-white shadow-sm`;
  };

  return (
    <div className="p-6 bg-[#f8fafc] text-slate-900 rounded-2xl shadow-xl border-2 border-indigo-900/15">
      {/* Executive Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b-2 border-indigo-900/10">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-indigo-950 text-amber-300 text-lg shadow-sm">
              🛠️
            </span>
            <h2 className="text-2xl font-extrabold tracking-tight text-indigo-950">
              Technical Industrial {examType === 'PRE_MOCK' ? 'Pre-Mock' : 'Mock'} Ledger
            </h2>
            <span
              className={`px-3 py-1 text-[11px] font-semibold rounded-full border transition-colors duration-200 ${
                !isOnline || syncStatus === 'queued'
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : syncStatus === 'saving'
                  ? 'bg-indigo-50 text-indigo-900 border-indigo-300'
                  : 'bg-teal-50 text-teal-900 border-teal-300'
              }`}
            >
              {!isOnline
                ? '● Offline Vault Active (Auto-Syncs When Online)'
                : syncStatus === 'saving'
                ? '● Recording to Ledger...'
                : syncStatus === 'queued'
                ? '● Offline Entries Queued (Syncing...)'
                : '● Live Database Synced + Offline Ready'}
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1.5">
            Institution: <strong className="text-slate-950">{schoolDisplayName}</strong> | Session:{' '}
            <strong className="text-slate-950">{currentAcademicYear}</strong> | Candidates:{' '}
            <strong className="text-indigo-900">{rankedCandidates.length}</strong>
            <span className="ml-2 text-teal-800 font-medium">
              • MINSEC TVEE Rule:{' '}
              {isAdvanced
                ? 'Pass A–E (45–100) | ≥ 4 papers (incl. ≥ 2 Core/Specialty & ≥ 2 Related)'
                : 'Pass A–C (50–100) | ≥ 5 papers (incl. ≥ 2 Core/Specialty & ≥ 1 Related)'}
            </span>
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-full text-xs font-semibold shadow-2xs transition-all duration-200 active:scale-[0.97] cursor-pointer"
          >
            ✕ Close Industrial Desk
          </button>
        )}
      </div>

      {/* Offline & Database Sync Ribbon */}
      <div className="mt-3 p-3.5 rounded-xl bg-white text-slate-900 border border-indigo-200/80 shadow-2xs text-xs flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong className="text-indigo-950">Industrial Ledger Sync:</strong>{' '}
          {!isOnline ? (
            <span className="text-amber-800 font-semibold">
              Offline mode active. Enter or revise scores freely — everything is saved locally in IndexedDB and syncs automatically once internet returns.
            </span>
          ) : lastSaveError ? (
            <span className="text-rose-700 font-semibold">
              Scores safely cached offline and compiled locally. ({lastSaveError})
            </span>
          ) : (
            <span className="text-teal-800 font-semibold">
              Connected — teacher &amp; admin scores auto-sync with Supabase and resume where you left off.
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={flushPendingQueue}
          className="px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-full text-[11px] font-bold transition-all duration-200 active:scale-[0.97] cursor-pointer shrink-0 shadow-2xs"
        >
          Sync Ledger Now
        </button>
      </div>

      {/* KPI Cards & One-Click Vector PDF Controls (A4 / A3 Ready) */}
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
        <div className="lg:col-span-7 grid grid-cols-3 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
              Candidates Sat
            </div>
            <div className="text-xl font-extrabold text-slate-950 mt-0.5">{totalSat}</div>
          </div>
          <div className="bg-indigo-950 text-white border border-indigo-900 rounded-xl p-3 shadow-2xs">
            <div className="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold">
              Passed Specialty
            </div>
            <div className="text-xl font-extrabold text-amber-300 mt-0.5">{totalPassed}</div>
          </div>
          <div className="bg-white border border-teal-300/80 rounded-xl p-3 shadow-2xs">
            <div className="text-[11px] uppercase tracking-wider text-teal-800 font-semibold">
              Overall Pass Rate
            </div>
            <div className="text-xl font-extrabold text-indigo-900 mt-0.5">{passPercentage}%</div>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-wrap lg:justify-end items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMinsecPreview(true)}
            className="px-4 py-2.5 text-xs font-semibold bg-white hover:bg-slate-100 text-indigo-950 rounded-full border border-indigo-900/25 shadow-2xs transition-all duration-200 active:scale-[0.97] cursor-pointer"
          >
            👁️ Preview Broad Sheet
          </button>

          <div className="inline-flex items-center bg-white border border-slate-300 rounded-full p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setPdfPaperSize('a4')}
              className={`px-2.5 py-1.5 text-[11px] font-bold rounded-full transition cursor-pointer ${
                pdfPaperSize === 'a4'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
              title="Format downloaded PDF for A4 paper"
            >
              A4
            </button>
            <button
              type="button"
              onClick={() => setPdfPaperSize('a3')}
              className={`px-2.5 py-1.5 text-[11px] font-bold rounded-full transition cursor-pointer ${
                pdfPaperSize === 'a3'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
              title="Format downloaded PDF for A3 broadsheet paper"
            >
              A3
            </button>
          </div>

          <button
            type="button"
            onClick={handleOneClickDownloadPdf}
            className="px-5 py-2.5 text-xs font-bold bg-indigo-950 hover:bg-indigo-900 text-amber-200 rounded-full shadow-sm transition-all duration-200 active:scale-[0.97] cursor-pointer"
          >
            📄 Download MINSEC PDF
          </button>
         <button
            type="button"
            onClick={() => setShowMinsecPreview(true)}
            className="px-4 py-2.5 text-xs font-semibold bg-blue-700 hover:bg-blue-600 text-white rounded-full shadow-2xs transition cursor-pointer"
          >
            🔍 Preview Broad Sheet
          </button>
          <button
            type="button"
            onClick={handleOneClickDownloadPdf}
            className="px-4 py-2.5 text-xs font-semibold bg-teal-700 hover:bg-teal-600 text-white rounded-full shadow-2xs transition cursor-pointer"
          >
            ⬇ One-Click PDF
          </button>
        </div>
      </div>

      {/* Mode, Exam Session, Class Level & Industrial Trade Filters */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-3">
          <div className={pillGroupClass}>
            <button
              type="button"
              onClick={() => setViewMode('compiled')}
              className={getExecutiveToggleBtnClass(viewMode === 'compiled', 'indigo')}
            >
              MINSEC Specialty Merit
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={getExecutiveToggleBtnClass(viewMode === 'grid', 'indigo')}
            >
              Enter Marks (/100)
            </button>
          </div>

          <div className={pillGroupClass}>
            <button
              type="button"
              onClick={() => setExamType('PRE_MOCK')}
              className={getExecutiveToggleBtnClass(examType === 'PRE_MOCK', 'teal')}
            >
              Pre-Mock
            </button>
            <button
              type="button"
              onClick={() => setExamType('MOCK')}
              className={getExecutiveToggleBtnClass(examType === 'MOCK', 'teal')}
            >
              Mock
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={examLevel}
            onChange={(e) => setExamLevel(e.target.value)}
            className="bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-800 rounded-full px-4 py-2 shadow-2xs transition-colors focus:outline-none focus:border-indigo-700 cursor-pointer"
          >
            {levelOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={selectedTrade}
            onChange={(e) => setSelectedTrade(e.target.value)}
            className="bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-800 rounded-full px-4 py-2 shadow-2xs transition-colors focus:outline-none focus:border-indigo-700 cursor-pointer"
          >
            <option value="ALL">All Industrial Specialties ({availableTrades.length})</option>
            {availableTrades.map((trade) => {
              const badge = resolveMinsecIndustrialSpecialtyBadge(trade);
              return (
                <option key={trade} value={trade}>
                  {trade} — {badge.code}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* Search, Highlight & Smooth Horizontal Scroll Bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 bg-white p-2.5 rounded-xl border border-slate-200">
        <div className="flex flex-1 min-w-[220px] items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="🔍 Search industrial candidate by name or matricule..."
            className="w-full max-w-md bg-slate-50 border border-slate-300 rounded-full px-4 py-1.5 text-xs text-slate-900 placeholder-slate-400 transition-colors focus:outline-none focus:bg-white focus:border-indigo-700"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-3 py-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-full font-medium transition active:scale-[0.97] cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          {viewMode === 'grid' && allocatedSubjects.length > 0 && (
            <div className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-full p-1">
              <button
                type="button"
                onClick={() => panTableHorizontally(-320)}
                title="Scroll subjects left"
                className="px-2.5 py-0.5 rounded-full bg-white hover:bg-indigo-50 text-slate-800 font-semibold border border-slate-200 transition active:scale-95 cursor-pointer"
              >
                ‹ Left
              </button>
              <span className="px-1.5 text-[11px] text-slate-500">Shift + Wheel</span>
              <button
                type="button"
                onClick={() => panTableHorizontally(320)}
                title="Scroll subjects right"
                className="px-2.5 py-0.5 rounded-full bg-white hover:bg-indigo-50 text-slate-800 font-semibold border border-slate-200 transition active:scale-95 cursor-pointer"
              >
                Right ›
              </button>
            </div>
          )}

          {highlightedIds.length > 0 && (
            <button
              type="button"
              onClick={clearHighlights}
              className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded-full font-semibold transition active:scale-[0.97] cursor-pointer"
            >
              Clear Pinned ({highlightedIds.length})
            </button>
          )}
        </div>
      </div>

      {/* Main Content View: Official CGCEB / MINSEC Per-Specialty Publication Sections */}
      {viewMode === 'compiled' ? (
        <div
          ref={compiledScrollRef}
          onScroll={(e) =>
            persistReadingSession({ compiledTop: e.currentTarget.scrollTop })
          }
          className="mt-4 max-h-[70vh] overflow-auto scroll-smooth space-y-5 pr-1"
        >
          {groupedByTrade.length > 0 ? (
            groupedByTrade.map(([tradeName, tradeCandidates]) => {
              const badge = resolveMinsecIndustrialSpecialtyBadge(tradeName);
              const passedInTrade = tradeCandidates.filter((c) => c.isPassed);
              const singleSubjInTrade = tradeCandidates.filter(
                (c) => !c.isPassed && c.numPassed > 0
              );
              const tradeRate =
                tradeCandidates.length > 0
                  ? ((passedInTrade.length / tradeCandidates.length) * 100).toFixed(2)
                  : '0.00';

              return (
                <div
                  key={tradeName}
                  className="rounded-xl border border-indigo-900/20 bg-white shadow-2xs overflow-hidden"
                >
                  {/* Official MINSEC Specialty Header Bar */}
                  <div className="bg-indigo-950 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b-2 border-teal-500">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="px-2.5 py-0.5 text-[11px] font-mono font-extrabold bg-amber-400 text-indigo-950 rounded-md">
                        {badge.code}
                      </span>
                      <h3 className="text-sm font-extrabold uppercase tracking-wide text-amber-100">
                        SPECIALTY: {tradeName}
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="text-indigo-200">
                        Sat: <strong className="text-white">{tradeCandidates.length}</strong>
                      </span>
                      <span className="text-indigo-200">
                        Passed Specialty:{' '}
                        <strong className="text-amber-300">{passedInTrade.length}</strong>
                      </span>
                      <span className="text-indigo-200">
                        Single Subj:{' '}
                        <strong className="text-white">{singleSubjInTrade.length}</strong>
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-900 border border-indigo-700 font-bold text-teal-200">
                        {tradeRate}% Passed
                      </span>
                    </div>
                  </div>

                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-indigo-900/10 text-indigo-950 text-xs border-b border-slate-200">
                        <th className="p-3 w-12 text-center">Pin</th>
                        <th className="p-3 w-16">Merit</th>
                        <th className="p-3">Candidate Name</th>
                        <th className="p-3">Class</th>
                        <th className="p-3 text-center">Papers Passed</th>
                        <th className="p-3">
                          Passed Subjects (Grade Before Subject • ★ = Core/Specialty)
                        </th>
                        <th className="p-3">MINSEC Verdict</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tradeCandidates.map((student, idx) => {
                        const isHighlighted = highlightedIds.includes(student.id);
                        return (
                          <tr
                            key={student.id}
                            onClick={() => toggleHighlightStudent(student.id)}
                            className={`border-b border-slate-200 cursor-pointer transition-colors duration-150 ${
                              isHighlighted
                                ? 'bg-amber-50/90 hover:bg-amber-100/70 border-l-4 border-l-amber-600'
                                : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="p-3 text-center">
                              <input
                                type="checkbox"
                                checked={isHighlighted}
                                onChange={() => {}}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleHighlightStudent(student.id);
                                }}
                                aria-label={`Highlight ${student.name}`}
                                className="accent-indigo-800 cursor-pointer rounded"
                              />
                            </td>
                            <td className="p-3 text-slate-600 font-mono font-bold">{idx + 1}</td>
                            <td className="p-3 font-bold text-slate-900">
                              <div>
                                {student.name}
                                {isHighlighted && (
                                  <span className="ml-2 px-2 py-0.5 text-[10px] font-bold bg-indigo-900 text-white rounded-full">
                                    PINNED
                                  </span>
                                )}
                              </div>
                              {student.matriculeDisplay && (
                                <div className="text-[10px] font-mono text-slate-400">
                                  {student.matriculeDisplay}
                                </div>
                              )}
                            </td>
                            <td className="p-3 text-xs font-semibold text-slate-700">
                              {student.studentClass}
                            </td>
                            <td className="p-3 text-center">
                              <div className="font-extrabold text-indigo-900">
                                {student.numPassed} {student.numPassed === 1 ? 'Paper' : 'Papers'}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {student.specialtyPassed} Core • {student.relatedPassed} Rel.
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-1.5">
                                {student.passedSubjects.length > 0 ? (
                                  student.passedSubjects.map((sub) => (
                                    <span
                                      key={sub.subject_name}
                                      className={`px-2 py-0.5 text-xs rounded-md border ${
                                        sub.moduleType === 'SPECIALTY'
                                          ? 'bg-indigo-50 text-indigo-950 border-indigo-300 font-medium'
                                          : sub.moduleType === 'RELATED'
                                          ? 'bg-teal-50 text-teal-950 border-teal-300'
                                          : 'bg-slate-100 text-slate-700 border-slate-300'
                                      }`}
                                    >
                                      <strong>({sub.letter_grade})</strong> {sub.subject_name}
                                      {sub.moduleType === 'SPECIALTY' ? ' ★' : ''}
                                    </span>
                                  ))
                                ) : student.recordedCount > 0 ? (
                                  <span className="text-xs text-amber-700 italic">
                                    0 papers passed ({student.recordedCount} below MINSEC pass grade)
                                  </span>
                                ) : (
                                  <span className="text-xs text-slate-400 italic">
                                    0 papers passed yet
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3">
                              <span
                                className={`px-2.5 py-1 text-xs font-bold rounded-full whitespace-nowrap ${
                                  student.verdictCategory === 'PASSED_SPECIALTY'
                                    ? 'bg-teal-100 text-teal-900 border border-teal-300'
                                    : student.verdictCategory === 'SINGLE_SUBJECTS'
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : 'bg-rose-100 text-rose-800 border border-rose-200'
                                }`}
                              >
                                {student.verdictCategory === 'PASSED_SPECIALTY'
                                  ? 'PASSED SPECIALTY'
                                  : student.verdictCategory === 'SINGLE_SUBJECTS'
                                  ? `SINGLE SUBJECTS (${student.numPassed})`
                                  : 'FAILED'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center text-slate-500 text-xs bg-white rounded-xl border border-slate-200">
              No industrial candidates found for {schoolDisplayName} in {activeLevelTitle}.
            </div>
          )}
        </div>
      ) : (
        /* EXECUTIVE MARK ENTRY GRID WITH 2D STICKY HEADERS */
        <div className="mt-4">
          {!canEnterMarks && (
            <div className="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900">
              Mark entry is restricted because no examination class or subject is assigned.
            </div>
          )}

          {allocatedSubjects.length === 0 ? (
            <div className="p-8 text-center text-amber-950 bg-amber-50 rounded-xl border border-amber-200 text-xs">
              No subjects have been allocated in <strong>Class &amp; Coefficient Settings</strong> for{' '}
              <strong>{activeLevelTitle}</strong>
              {selectedTrade !== 'ALL' ? ` (${selectedTrade})` : ''}.
            </div>
          ) : (
            <div
              ref={gridScrollRef}
              onWheel={handleTableWheel}
              onScroll={(e) =>
                persistReadingSession({
                  gridTop: e.currentTarget.scrollTop,
                  gridLeft: e.currentTarget.scrollLeft
                })
              }
              className="w-full max-h-[68vh] overflow-auto scroll-smooth rounded-xl border border-slate-300 bg-white shadow-2xs"
            >
              <table className="min-w-max w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-indigo-950 text-amber-100 text-xs">
                    <th className="sticky top-0 left-0 z-30 bg-indigo-950 p-3 border-r border-b border-indigo-800 w-10 text-center">
                      Pin
                    </th>
                    <th className="sticky top-0 left-10 z-30 bg-indigo-950 p-3 border-r border-b border-indigo-800 w-12">
                      N°
                    </th>
                    <th className="sticky top-0 left-[88px] z-30 bg-indigo-950 p-3 border-r border-b border-indigo-800 w-[230px] min-w-[230px] shadow-[4px_0_8px_rgba(30,27,75,0.2)]">
                      Candidate Name
                    </th>
                    <th className="sticky top-0 z-20 bg-indigo-950 p-3 border-r border-b border-indigo-800 min-w-[175px]">
                      Class &amp; Specialty
                    </th>
                    {allocatedSubjects.map((subj) => (
                      <th
                        key={subj.id}
                        className="sticky top-0 z-20 bg-indigo-950 p-2.5 border-r border-b border-indigo-800 text-center min-w-[150px]"
                      >
                        <div className="leading-tight font-semibold text-white">
                          {subj.name}
                          {subj.moduleType === 'SPECIALTY' && (
                            <span title="Core / Specialty Subject" className="ml-1 text-amber-300">
                              ★
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-indigo-200 font-normal mt-0.5">
                          <span className="font-mono text-amber-200">{subj.code}</span> •{' '}
                          {subj.moduleType === 'SPECIALTY'
                            ? 'Core/Spec'
                            : subj.moduleType === 'RELATED'
                            ? 'Related'
                            : 'General'}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {candidates.length > 0 ? (
                    candidates.map((student, idx) => {
                      const isHighlighted = highlightedIds.includes(student.id);
                      const rowBg = isHighlighted
                        ? 'bg-amber-50'
                        : 'bg-white group-hover:bg-slate-50';
                      const stuTrade = normalizeTrade(student.trades_series || student.series);
                      const specBadge = resolveMinsecIndustrialSpecialtyBadge(stuTrade);

                      return (
                        <tr
                          key={student.id}
                          className={`border-b border-slate-200 group transition-colors duration-150 ${
                            isHighlighted ? 'bg-amber-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td
                            onClick={() => toggleHighlightStudent(student.id)}
                            className={`sticky left-0 z-10 ${rowBg} p-3 border-r border-slate-200 text-center cursor-pointer`}
                          >
                            <input
                              type="checkbox"
                              checked={isHighlighted}
                              onChange={() => {}}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleHighlightStudent(student.id);
                              }}
                              aria-label={`Highlight ${student.fullName || student.name}`}
                              className="accent-indigo-800 cursor-pointer rounded"
                            />
                          </td>
                          <td
                            onClick={() => toggleHighlightStudent(student.id)}
                            className={`sticky left-10 z-10 ${rowBg} p-3 border-r border-slate-200 text-slate-500 font-mono cursor-pointer`}
                          >
                            {idx + 1}
                          </td>
                          <td
                            onClick={() => toggleHighlightStudent(student.id)}
                            className={`sticky left-[88px] z-10 ${rowBg} p-3 border-r border-slate-200 font-bold w-[230px] min-w-[230px] shadow-[4px_0_8px_rgba(15,23,42,0.06)] cursor-pointer ${
                              isHighlighted ? 'text-indigo-950' : 'text-slate-900'
                            }`}
                          >
                            {student.fullName || student.full_name || student.name}
                          </td>
                          <td
                            onClick={() => toggleHighlightStudent(student.id)}
                            className="p-3 border-r border-slate-200 text-xs text-slate-600 whitespace-nowrap cursor-pointer"
                          >
                            <div className="font-semibold text-slate-800">
                              {student.classLevel || student.class_name || '—'}
                            </div>
                            <div className="text-[11px] text-teal-900 font-medium">
                              {stuTrade || '—'}{' '}
                              <span className="font-mono text-[10px] text-indigo-800">
                                [{specBadge.code}]
                              </span>
                            </div>
                          </td>
                          {allocatedSubjects.map((subj) => {
                            const isAllocated = isSubjectAllocatedToStudent(student, subj.name);
                            if (!isAllocated) {
                              return (
                                <td
                                  key={subj.id}
                                  className="p-1.5 border-r border-slate-200 text-center bg-slate-100/80 text-slate-400 text-xs"
                                  title="Not allocated to this class/specialty"
                                >
                                  —
                                </td>
                              );
                            }

                            const cellKey = `${student.id}_${subj.name}`;
                            const record = marksData[cellKey];
                            const hasDraft = Object.prototype.hasOwnProperty.call(
                              draftInputs,
                              cellKey
                            );
                            const hasSavedMark =
                              record &&
                              record.mark_100 !== '' &&
                              record.mark_100 !== undefined &&
                              record.mark_100 !== null;

                            const displayVal = hasDraft
                              ? draftInputs[cellKey]
                              : hasSavedMark
                              ? String(record.mark_100)
                              : '';

                            const hasAnyMark = displayVal !== '';
                            const liveGrade = hasSavedMark
                              ? resolveIndustrialGrade(Number(record.mark_100), isAdvanced)
                              : '';

                            return (
                              <td
                                key={subj.id}
                                className="p-1.5 border-r border-slate-200 text-center"
                              >
                                <div className="flex items-center justify-center gap-1">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    disabled={!canEnterMarks}
                                    value={displayVal}
                                    onChange={(e) =>
                                      handleScoreChange(student, subj.name, e.target.value)
                                    }
                                    onBlur={() => handleScoreBlur(student, subj.name)}
                                    placeholder="/100"
                                    className="w-16 bg-slate-50 border border-slate-300 rounded-lg text-center py-1 font-mono font-bold text-indigo-950 placeholder-slate-400 transition-colors focus:outline-none focus:bg-white focus:border-indigo-700 focus:ring-2 focus:ring-indigo-600/20 disabled:opacity-50"
                                  />
                                  {hasAnyMark && canEnterMarks && (
                                    <button
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleScoreChange(student, subj.name, '');
                                      }}
                                      title="Clear mark back to unfilled (/100)"
                                      className="text-xs leading-none px-1.5 py-1 rounded-lg bg-slate-200 hover:bg-rose-600 text-slate-700 hover:text-white transition-all duration-150 active:scale-95 cursor-pointer font-bold"
                                    >
                                      ×
                                    </button>
                                  )}
                                  {liveGrade && (
                                    <span
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                                        checkIndustrialPassing(liveGrade, isAdvanced)
                                          ? 'text-teal-900 bg-teal-100 border border-teal-300'
                                          : 'text-slate-600 bg-slate-200'
                                      }`}
                                    >
                                      {liveGrade}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td
                        colSpan={allocatedSubjects.length + 4}
                        className="p-8 text-center text-slate-500 text-xs"
                      >
                        No industrial candidates found for {schoolDisplayName} in {activeLevelTitle}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MINSEC Broad Sheet Preview Modal */}
      {showMinsecPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white text-slate-900 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-8 border-2 border-indigo-900/20">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-indigo-950 pb-4 mb-5">
              <div>
                <h2 className="text-xl font-extrabold uppercase tracking-wide text-indigo-950">
                  {schoolDisplayName}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  MINSEC — TECHNICAL &amp; VOCATIONAL EDUCATION (INDUSTRIAL) | ACADEMIC YEAR:{' '}
                  {currentAcademicYear}
                </p>
                <p className="text-sm font-bold text-teal-800 mt-1 uppercase">
                  {activeLevelTitle} — {examType === 'PRE_MOCK' ? 'PRE-MOCK' : 'MOCK'} BROAD SHEET
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center bg-slate-100 border border-slate-300 rounded-full p-0.5">
                  <button
                    type="button"
                    onClick={() => setPdfPaperSize('a4')}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-full cursor-pointer ${
                      pdfPaperSize === 'a4'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    A4
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfPaperSize('a3')}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-full cursor-pointer ${
                      pdfPaperSize === 'a3'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    A3
                  </button>
                 
                </div>
                <button
                  type="button"
                  onClick={handleOneClickDownloadPdf}
                  className="px-4 py-2 bg-indigo-950 hover:bg-indigo-900 text-amber-200 text-xs font-bold rounded-full shadow transition-all duration-200 active:scale-[0.97] cursor-pointer"
                >
                  📄 Download {pdfPaperSize.toUpperCase()} PDF
                </button>
                <button
                  type="button"
                  onClick={() => setShowMinsecPreview(false)}
                  className="px-3.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold rounded-full transition-all duration-200 active:scale-[0.97] cursor-pointer"
                >
                  ✕ Close
                </button>
                <button
            type="button"
            onClick={() => setShowMinsecPreview(true)}
            className="px-4 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-full shadow-sm transition cursor-pointer"
          >
            🔍 Preview Broad Sheet
          </button>
<button
            type="button"
            onClick={() => setShowMinsecPreview(true)}
            className="px-4 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-full shadow-sm transition cursor-pointer"
          >
            🔍 Preview Broad Sheet
          </button>
         
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 mb-6 text-center text-sm">
              <div>
                <div className="text-xs text-slate-500 uppercase">Total Sat</div>
                <div className="font-extrabold text-lg text-slate-950">{totalSat}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500 uppercase">Passed Specialty</div>
                <div className="font-extrabold text-lg text-teal-800">{totalPassed}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500 uppercase">Percentage Passed</div>
                <div className="font-extrabold text-lg text-indigo-800">{passPercentage}%</div>
              </div>
            </div>

            <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-950 border-l-4 border-teal-700 pl-2 mb-2">
              Percentage Passed Per Subject
            </h3>
            <table className="w-full border-collapse border border-slate-300 text-xs mb-6">
              <thead>
                <tr className="bg-indigo-100 text-indigo-950">
                  <th className="border border-slate-300 p-2 text-center w-24">MINSEC Code</th>
                  <th className="border border-slate-300 p-2 text-left">Subject</th>
                  <th className="border border-slate-300 p-2 text-center">Sat</th>
                  <th className="border border-slate-300 p-2 text-center">Passed</th>
                  <th className="border border-slate-300 p-2 text-center">% Passed</th>
                </tr>
              </thead>
              <tbody>
                {subjectStats.length > 0 ? (
                  subjectStats.map((st) => (
                    <tr key={st.subject}>
                      <td className="border border-slate-300 p-2 text-center font-mono font-semibold text-indigo-900">
                        {st.minsecCode}
                      </td>
                      <td className="border border-slate-300 p-2 font-medium">
                        {st.subject}
                        {st.moduleType === 'SPECIALTY' && (
                          <span className="ml-1.5 text-[10px] font-bold text-teal-800">
                            [Core/Specialty ★]
                          </span>
                        )}
                      </td>
                      <td className="border border-slate-300 p-2 text-center">{st.sat}</td>
                      <td className="border border-slate-300 p-2 text-center">{st.passed}</td>
                      <td className="border border-slate-300 p-2 text-center font-bold">
                        {st.rate}%
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={5}
                      className="border border-slate-300 p-4 text-center text-slate-500"
                    >
                      No allocated subjects found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {groupedByTrade.map(([tradeName, tradeCandidates]) => {
              const badge = resolveMinsecIndustrialSpecialtyBadge(tradeName);
              const passedInTrade = tradeCandidates.filter((c) => c.isPassed);
              const singleSubjectInTrade = tradeCandidates.filter(
                (c) => !c.isPassed && c.numPassed > 0
              );
              const failedZeroInTrade = tradeCandidates.filter(
                (c) => !c.isPassed && c.numPassed === 0
              );

              return (
                <div key={tradeName} className="mb-6">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-950 border-l-4 border-indigo-800 pl-2 mb-2">
                    SPECIALTY: {tradeName} [{badge.code}] — PASSED IN SPECIALTY:{' '}
                    {passedInTrade.length} / {tradeCandidates.length}
                  </h3>
                  <table className="w-full border-collapse border border-slate-300 text-xs">
                    <thead>
                      <tr className="bg-indigo-100 text-indigo-950">
                        <th className="border border-slate-300 p-2 text-center w-12">Merit</th>
                        <th className="border border-slate-300 p-2 text-left">Candidate Name</th>
                        <th className="border border-slate-300 p-2 text-left">Class</th>
                        <th className="border border-slate-300 p-2 text-center w-28">
                          Papers Passed
                        </th>
                        <th className="border border-slate-300 p-2 text-left">
                          Passed Subjects (Grade Before Subject)
                        </th>
                        <th className="border border-slate-300 p-2 text-center w-32">Verdict</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...passedInTrade, ...singleSubjectInTrade, ...failedZeroInTrade].map(
                        (stu, idx) => (
                          <tr key={stu.id}>
                            <td className="border border-slate-300 p-2 text-center font-mono">
                              {idx + 1}
                            </td>
                            <td className="border border-slate-300 p-2 font-bold">{stu.name}</td>
                            <td className="border border-slate-300 p-2">{stu.studentClass}</td>
                            <td className="border border-slate-300 p-2 text-center font-bold">
                              {stu.numPassed} ({stu.specialtyPassed} Core)
                            </td>
                            <td className="border border-slate-300 p-2">
                              {stu.passedSubjects.length > 0 ? (
                                stu.passedSubjects.map((sub, i) => (
                                  <span key={sub.subject_name}>
                                    <strong>({sub.letter_grade})</strong> {sub.subject_name}
                                    {i < stu.passedSubjects.length - 1 ? ', ' : ''}
                                  </span>
                                ))
                              ) : (
                                <span className="italic text-slate-400">
                                  No paper passed yet
                                </span>
                              )}
                            </td>
                            <td className="border border-slate-300 p-2 text-center font-bold">
                              {stu.verdictCategory === 'PASSED_SPECIALTY'
                                ? 'PASSED SPECIALTY'
                                : stu.verdictCategory === 'SINGLE_SUBJECTS'
                                ? `SINGLE SUBJ (${stu.numPassed})`
                                : 'FAILED'}
                            </td>
                          </tr>
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {showMinsecPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="flex h-[92vh] w-full max-w-[96vw] flex-col overflow-hidden rounded-2xl border border-indigo-800 bg-slate-900 text-slate-100 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-amber-200">
                  {String(schoolDisplayName).toUpperCase()} — {activeLevelTitle} ({examType === 'PRE_MOCK' ? 'Pre-Mock' : 'Mock'}) Broad Sheet
                </h3>
                <p className="text-xs text-slate-400">
                  Session: {currentAcademicYear} | Sat: {totalSat} | Passed Specialty: {totalPassed} ({passPercentage}%)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOneClickDownloadPdf}
                  className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500 cursor-pointer"
                >
                  ⬇️ One-Click Broad Sheet PDF ({pdfPaperSize.toUpperCase()})
                </button>
                <button
                  type="button"
                  onClick={() => setShowMinsecPreview(false)}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  ✕ Close Full Mode
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-indigo-950 text-amber-200">
                    <th className="border border-slate-700 px-2 py-2 text-center">#</th>
                    <th className="border border-slate-700 px-2.5 py-2">Candidate Name</th>
                    <th className="border border-slate-700 px-2 py-2 text-center">Specialty</th>
                    <th className="border border-slate-700 px-2 py-2 text-center">Passed</th>
                    {allocatedSubjects.map((subj) => (
                      <th key={subj.id || subj.name} className="border border-slate-700 px-2 py-2 text-center">
                        {subj.name}
                      </th>
                    ))}
                    <th className="border border-slate-700 px-2 py-2 text-center">Verdict</th>
                  </tr>
                </thead>
                <tbody>
                  {rankedCandidates.map((stu, idx) => (
                    <tr key={stu.id || idx} className="odd:bg-slate-900 even:bg-slate-800/50">
                      <td className="border border-slate-700 px-2 py-1.5 text-center font-semibold">{idx + 1}</td>
                      <td className="border border-slate-700 px-2.5 py-1.5 font-semibold text-white">{stu.name}</td>
                      <td className="border border-slate-700 px-2 py-1.5 text-center">{stu.minsecSpecialtyCode || stu.studentTrade}</td>
                      <td className={`border border-slate-700 px-2 py-1.5 text-center font-bold ${stu.isPassed ? 'text-blue-400' : 'text-red-400'}`}>
                        {stu.numPassed}
                      </td>
                      {allocatedSubjects.map((subj) => {
                        const rec = marksData[`${stu.id}_${subj.name}`];
                        if (!rec || rec.mark_100 === '' || rec.mark_100 === undefined || rec.mark_100 === null) {
                          return (
                            <td key={subj.id || subj.name} className="border border-slate-700 px-2 py-1.5 text-center text-slate-500">
                              -
                            </td>
                          );
                        }
                        const numMark = Number(rec.mark_100);
                        const grade = resolveIndustrialGrade(numMark, isAdvanced);
                        const passedSub = checkIndustrialPassing(grade, isAdvanced);
                        return (
                          <td
                            key={subj.id || subj.name}
                            className={`border border-slate-700 px-2 py-1.5 text-center font-semibold ${passedSub ? 'text-blue-400' : 'text-red-400'}`}
                          >
                            {numMark} ({grade})
                          </td>
                        );
                      })}
                      <td className={`border border-slate-700 px-2 py-1.5 text-center font-bold ${stu.isPassed ? 'text-blue-400' : 'text-red-400'}`}>
                        {stu.isPassed ? 'PASSED' : stu.numPassed > 0 ? `SUBJ (${stu.numPassed})` : 'FAILED'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}