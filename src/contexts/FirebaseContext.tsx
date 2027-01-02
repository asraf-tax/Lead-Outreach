import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  User,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  gmailSenderAuth,
  gmailSendProvider,
  gmailReadProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  Lead,
  LeadStatus,
  Template,
  OutreachActivity,
  ConstructionSpecialty,
  ServiceOffering,
  SenderProfile,
} from '../types';
import { hasLeadEmail, isRealOwnerName } from '../utils/leadIntel';

export type SyncStatus = 'local-only' | 'connecting' | 'live' | 'error';

export const DEFAULT_SENDER_PROFILE: SenderProfile = {
  senderName: 'Asraf',
  senderEmail: 'asraf.mba77@gmail.com',
  firmName: '',
  senderTitle: 'Accountant | Bookkeeper | US Tax Preparer',
  senderPhone: '',
  bookingLink: 'https://calendly.com/asrafbookkeeping/30min',
  portfolioUrl: 'https://asrafbookkeeping.github.io/',
  upworkUrl: 'https://www.upwork.com/freelancers/asraf',
  linkedinProfileUrl: 'https://www.linkedin.com/in/md-asraf-ali-mba/',
  defaultServiceFocus: ServiceOffering.BOOKKEEPING,
};

export interface SyncProgress {
  active: boolean;
  done: number;
  total: number;
  label: string;
}

export interface SyncDiagnostics {
  localCount: number;
  cloudCount: number;
  localEmailCount?: number;
  cloudEmailCount?: number;
  unsyncedToCloudCount?: number;
  uploadedCount: number;
  skippedCount: number;
  lastError: string | null;
  currentHost: string;
}

export interface BatchUpdateResult {
  savedIds: string[];
  failedIds: string[];
  lastError: string | null;
}

export interface SyncEmailsResult {
  addedCount: number;
  upgradedCount: number;
  totalSynced: number;
  cloudSynced: boolean;
}

export interface GmailDeliveryReport {
  sentEmails: string[];
  bouncedEmails: string[];
  repliedEmails: string[];
  bounceDetails: Record<string, string>;
  replyDetails: Record<string, string>;
  checkedAt: string;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  syncStatus: SyncStatus;
  syncNotice: string | null;
  syncProgress: SyncProgress | null;
  syncDiagnostics: SyncDiagnostics;
  authError: string | null;
  clearAuthError: () => void;
  leads: Lead[];
  customTemplates: Template[];
  activities: OutreachActivity[];
  senderProfile: SenderProfile;
  hasGmailAccess: boolean;
  hasGmailReadAccess: boolean;
  gmailSenderEmail: string | null;
  signInWithGoogle: () => Promise<void>;
  connectGmailAccess: (hintEmail?: string) => Promise<string | null>;
  connectGmailReadAccess: (hintEmail?: string) => Promise<string | null>;
  disconnectGmailSender: () => Promise<void>;
  sendEmailViaGmail: (params: {
    to: string;
    subject: string;
    body: string;
    replyTo?: string;
  }) => Promise<{ id: string; threadId?: string }>;
  checkGmailDeliveryReport: (targetEmails: string[]) => Promise<GmailDeliveryReport>;
  signOutUser: () => Promise<void>;
  syncLocalToCloudNow: () => Promise<SyncDiagnostics>;
  cancelCloudSync: () => void;
  syncDiscoveredEmailLeads: (extraCandidateLeads?: Lead[]) => Promise<SyncEmailsResult>;
  importLeadsBackup: (importedLeads: Lead[]) => Promise<number>;
  updateSenderProfile: (updates: Partial<SenderProfile>) => Promise<void>;
  saveLead: (lead: Lead) => Promise<void>;
  saveLeadsBatch: (leadsToSave: Lead[]) => Promise<number>;
  removeLead: (id: string) => Promise<void>;
  bulkRemoveLeads: (ids: string[]) => Promise<void>;
  updateLeadStatus: (id: string, status: LeadStatus) => Promise<void>;
  bulkUpdateLeadStatus: (ids: string[], status: LeadStatus) => Promise<void>;
  updateLeadNotes: (id: string, notes: string) => Promise<void>;
  updateLeadRetainer: (id: string, monthlyRetainerValue: number) => Promise<void>;
  updateLeadDetails: (lead: Lead) => Promise<void>;
  batchUpdateLeadDetails: (updatedLeads: Lead[]) => Promise<BatchUpdateResult>;
  addTemplate: (template: Template) => Promise<void>;
  updateTemplate: (template: Template) => Promise<void>;
  removeTemplate: (id: string) => Promise<void>;
  saveOutreachActivity: (activity: Omit<OutreachActivity, 'updatedAt'>) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

const LOCAL_LEADS_KEY = 'c_lead_navigator_leads';
const LOCAL_LEADS_SAFETY_BACKUP_KEY = 'c_lead_navigator_leads_safety_backup';
const LOCAL_DISCOVERED_EMAILS_KEY = 'c_lead_navigator_discovered_emails';
const LOCAL_TEMPLATES_KEY = 'c_lead_navigator_templates';
const LOCAL_ACTIVITIES_KEY = 'c_lead_navigator_activities';
const LOCAL_SENDER_PROFILE_KEY = 'c_lead_navigator_sender_profile';
const LOCAL_OWNER_UID_KEY = 'c_lead_navigator_owner_uid';

export const DISCOVERED_EMAILS_EVENT = 'cln-discovered-emails-updated';
const IDB_NAME = 'c_lead_navigator_db';
const IDB_STORE = 'kv';

function compactEmailLeadRecord(item: Lead): Lead {
  return {
    id: sanitizeDocId(item.id, 'lead'),
    placeId: item.placeId,
    companyName: clampStr(item.companyName, 200, 'Local Business'),
    ownerName: clampStr(item.ownerName, 120, 'Owner / Principal'),
    ownerTitle: clampStr(item.ownerTitle, 80, 'Owner'),
    email: clampStr(item.email, 160, ''),
    phone: clampStr(item.phone, 40, ''),
    website: clampStr(item.website, 400, ''),
    contactUrl: clampStr(item.contactUrl, 400, ''),
    address: clampStr(item.address, 240, ''),
    googleMapsUrl: clampStr(item.googleMapsUrl, 400, ''),
    directoryUrl: clampStr(item.directoryUrl, 400, ''),
    linkedinUrl: clampStr(item.linkedinUrl, 400, ''),
    facebookUrl: clampStr(item.facebookUrl, 400, ''),
    instagramUrl: clampStr(item.instagramUrl, 400, ''),
    city: clampStr(item.city, 100, 'Orlando'),
    state: clampStr(item.state, 40, 'FL'),
    specialty: item.specialty,
    serviceFocus: item.serviceFocus,
    employeeCount: item.employeeCount ?? 5,
    estimatedRevenue: clampStr(item.estimatedRevenue, 80, '$500k - $1.5M'),
    bookkeepingSystem: clampStr(item.bookkeepingSystem, 80, 'QuickBooks Online'),
    verifiedSources: Array.isArray(item.verifiedSources) ? item.verifiedSources.slice(0, 5) : [],
    painPoints: Array.isArray(item.painPoints) ? item.painPoints.slice(0, 2) : [],
    saved: true,
    status: item.status || LeadStatus.DRAFT,
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: item.updatedAt || new Date().toISOString(),
  };
}

function mergeRicherLeadFields(base: Lead, candidate: Lead): Lead {
  const nextEmail = hasLeadEmail(candidate) ? candidate.email : base.email;
  const candidateHasOwner = isRealOwnerName(candidate.ownerName);
  const baseHasOwner = isRealOwnerName(base.ownerName);
  const nextOwnerName = candidateHasOwner ? candidate.ownerName : base.ownerName;
  const nextOwnerTitle = candidateHasOwner
    ? candidate.ownerTitle || base.ownerTitle
    : baseHasOwner
      ? base.ownerTitle
      : candidate.ownerTitle || base.ownerTitle;

  const sources = Array.from(
    new Set([...(base.verifiedSources || []), ...(candidate.verifiedSources || [])])
  ).slice(0, 8);

  return {
    ...base,
    ownerName: nextOwnerName,
    ownerTitle: nextOwnerTitle,
    email: nextEmail,
    phone: base.phone?.trim() ? base.phone : candidate.phone || base.phone,
    website: base.website?.trim() ? base.website : candidate.website || base.website,
    contactUrl: base.contactUrl?.trim() ? base.contactUrl : candidate.contactUrl || base.contactUrl,
    directoryUrl: base.directoryUrl?.trim() ? base.directoryUrl : candidate.directoryUrl || base.directoryUrl,
    linkedinUrl: base.linkedinUrl?.trim() ? base.linkedinUrl : candidate.linkedinUrl || base.linkedinUrl,
    facebookUrl: base.facebookUrl?.trim() ? base.facebookUrl : candidate.facebookUrl || base.facebookUrl,
    instagramUrl: base.instagramUrl?.trim() ? base.instagramUrl : candidate.instagramUrl || base.instagramUrl,
    bookkeepingSystem: base.bookkeepingSystem || candidate.bookkeepingSystem,
    verifiedSources: sources.length > 0 ? sources : base.verifiedSources,
    painPoints:
      base.painPoints && base.painPoints.length > 0
        ? base.painPoints
        : candidate.painPoints || [],
    updatedAt:
      (candidate.updatedAt || '').localeCompare(base.updatedAt || '') > 0
        ? candidate.updatedAt
        : base.updatedAt,
  };
}

function emitDiscoveredEmailsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DISCOVERED_EMAILS_EVENT));
  }
}

let cachedIdbPromise: Promise<IDBDatabase | null> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`SYNC_TIMEOUT: ${message}`));
      }
    }, ms);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      }
    );
  });
}

function isFirestoreTimeoutOrUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = String((err as any)?.code || '');
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    /SYNC_TIMEOUT|timed out|deadline[-_ ]exceeded|client is offline|unavailable/i.test(msg)
  );
}

function isFirestorePermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = String((err as any)?.code || '');
  return code === 'permission-denied' || /permission[-_ ]denied|missing or insufficient permissions/i.test(msg);
}

function openLeadIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (cachedIdbPromise) return cachedIdbPromise;

  cachedIdbPromise = new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const done = (dbInst: IDBDatabase | null) => {
      if (!settled) {
        settled = true;
        if (!dbInst) cachedIdbPromise = null;
        resolve(dbInst);
      }
    };
    const timer = setTimeout(() => done(null), 2500);
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const dbInst = req.result;
        if (!dbInst.objectStoreNames.contains(IDB_STORE)) {
          dbInst.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        const dbInst = req.result;
        dbInst.onversionchange = () => {
          try {
            dbInst.close();
          } catch {
            // ignore
          }
          cachedIdbPromise = null;
        };
        done(dbInst);
      };
      req.onerror = () => {
        clearTimeout(timer);
        done(null);
      };
      req.onblocked = () => {
        clearTimeout(timer);
        done(null);
      };
    } catch {
      clearTimeout(timer);
      done(null);
    }
  });
  return cachedIdbPromise;
}

async function saveLeadsToIdb(key: string, items: Lead[]): Promise<void> {
  const dbInst = await openLeadIdb();
  if (!dbInst) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => resolve(), 3000);
    try {
      const tx = dbInst.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(items, key);
      tx.oncomplete = () => {
        clearTimeout(timer);
        resolve();
      };
      tx.onerror = () => {
        clearTimeout(timer);
        resolve();
      };
      tx.onabort = () => {
        clearTimeout(timer);
        resolve();
      };
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function readLeadsFromIdb(key: string): Promise<Lead[]> {
  const dbInst = await openLeadIdb();
  if (!dbInst) return [];
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), 3000);
    try {
      const tx = dbInst.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        clearTimeout(timer);
        resolve(Array.isArray(req.result) ? req.result : []);
      };
      req.onerror = () => {
        clearTimeout(timer);
        resolve([]);
      };
    } catch {
      clearTimeout(timer);
      resolve([]);
    }
  });
}

export function sanitizeDocId(raw: unknown, fallbackPrefix = 'item'): string {
  const cleaned = String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

export function buildCompanyLocationKey(
  lead: Pick<Lead, 'companyName' | 'city' | 'state'>
): string {
  const norm = (s?: string) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const c = norm(lead.companyName);
  if (!c) return '';
  return `${c}|${norm(lead.city)}|${norm(lead.state)}`;
}

export function persistDiscoveredEmailLeads(candidateLeads: Lead[]): void {
  if (!Array.isArray(candidateLeads) || candidateLeads.length === 0) return;
  const emailLeads = candidateLeads.filter((l) => l && hasLeadEmail(l));
  if (emailLeads.length === 0) return;
  const existing = readStoredLeads(LOCAL_DISCOVERED_EMAILS_KEY);
  const merged = new Map<string, Lead>();
  const addEntry = (item: Lead) => {
    if (!item || !hasLeadEmail(item)) return;
    const key = sanitizeDocId(item.id, 'lead');
    const compact = compactEmailLeadRecord(item);
    const prev = merged.get(key);
    merged.set(key, prev ? mergeRicherLeadFields(prev, compact) : compact);
  };
  existing.forEach(addEntry);
  emailLeads.forEach(addEntry);
  const capped = Array.from(merged.values()).slice(-1800);
  safeSetLocalStorage(LOCAL_DISCOVERED_EMAILS_KEY, JSON.stringify(capped));
  emitDiscoveredEmailsUpdated();
}

export function removeDiscoveredEmailIds(syncedIds: string[]): void {
  if (!Array.isArray(syncedIds) || syncedIds.length === 0) return;
  const idSet = new Set(syncedIds.map((id) => sanitizeDocId(id, 'lead')));
  const existing = readDiscoveredEmailLeads();
  const remaining = existing.filter((l) => !idSet.has(sanitizeDocId(l.id, 'lead')));
  if (remaining.length === existing.length) return;
  try {
    if (remaining.length === 0) {
      localStorage.removeItem(LOCAL_DISCOVERED_EMAILS_KEY);
    } else {
      safeSetLocalStorage(LOCAL_DISCOVERED_EMAILS_KEY, JSON.stringify(remaining));
    }
    emitDiscoveredEmailsUpdated();
  } catch {
    // ignore
  }
}

export function readDiscoveredEmailLeads(): Lead[] {
  return readStoredLeads(LOCAL_DISCOVERED_EMAILS_KEY).filter((l) => l && hasLeadEmail(l));
}

function clampStr(val: string | undefined, maxLen: number, fallback = ''): string {
  const str = (val ?? fallback).toString();
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

function nonEmptyClamp(val: string | undefined, maxLen: number, fallback: string, minLen = 1): string {
  const trimmed = (val ?? '').toString().trim();
  const chosen = trimmed.length >= minLen ? trimmed : fallback;
  return chosen.length > maxLen ? chosen.slice(0, maxLen) : chosen;
}

function formatFirestoreDate(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function buildLeadCreatePayload(lead: Lead, ownerUid: string, docId: string) {
  const rawPainPoints = Array.isArray(lead.painPoints) && lead.painPoints.length > 0
    ? lead.painPoints
    : ['Monthly QuickBooks Online bank/card reconciliations & clean financials'];

  const safePainPoints = rawPainPoints
    .slice(0, 5)
    .map((p) => nonEmptyClamp(p, 500, 'Bookkeeping and tax optimization opportunity'))
    .filter((p) => p.length > 0);

  const safeSources = (Array.isArray(lead.verifiedSources) ? lead.verifiedSources : [])
    .slice(0, 8)
    .map((s) => clampStr(s, 100).trim())
    .filter((s) => s.length > 0);

  const safeState = nonEmptyClamp(lead.state, 40, 'FL', 2);

  const payload: Record<string, unknown> = {
    id: docId,
    ownerUid,
    companyName: nonEmptyClamp(lead.companyName, 200, 'Local Business'),
    ownerName: nonEmptyClamp(lead.ownerName, 120, 'Owner / Principal'),
    ownerTitle: nonEmptyClamp(lead.ownerTitle, 80, 'Owner'),
    email: clampStr(lead.email, 160, ''),
    phone: clampStr(lead.phone, 40, ''),
    city: nonEmptyClamp(lead.city, 100, 'Orlando'),
    state: safeState,
    specialty: nonEmptyClamp(lead.specialty, 80, ConstructionSpecialty.LOCAL_SERVICE),
    employeeCount: Math.max(0, Math.min(100000, Math.round(Number(lead.employeeCount) || 0))),
    estimatedRevenue: nonEmptyClamp(lead.estimatedRevenue, 80, '$500k - $1.5M'),
    bookkeepingSystem: nonEmptyClamp(lead.bookkeepingSystem, 80, 'QuickBooks Online'),
    painPoints: safePainPoints.length > 0 ? safePainPoints : ['Bookkeeping & payroll tax optimization'],
    status: Object.values(LeadStatus).includes(lead.status) ? lead.status : LeadStatus.DRAFT,
    isVerified: Boolean(lead.isVerified ?? true),
    saved: true,
    notes: clampStr(lead.notes, 4000, ''),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (lead.placeId) payload.placeId = clampStr(lead.placeId, 256);
  if (lead.website) payload.website = clampStr(lead.website, 400);
  if (lead.contactUrl) payload.contactUrl = clampStr(lead.contactUrl, 400);
  if (lead.address) payload.address = clampStr(lead.address, 300);
  if (lead.googleMapsUrl) payload.googleMapsUrl = clampStr(lead.googleMapsUrl, 500);
  if (lead.directoryUrl) payload.directoryUrl = clampStr(lead.directoryUrl, 500);
  if (lead.linkedinUrl) payload.linkedinUrl = clampStr(lead.linkedinUrl, 400);
  if (lead.facebookUrl) payload.facebookUrl = clampStr(lead.facebookUrl, 400);
  if (lead.instagramUrl) payload.instagramUrl = clampStr(lead.instagramUrl, 400);
  if (lead.serviceFocus) payload.serviceFocus = clampStr(lead.serviceFocus, 100);
  if (typeof lead.rating === 'number' && Number.isFinite(lead.rating)) {
    payload.rating = Math.max(0, Math.min(5, Number(lead.rating.toFixed(1))));
  }
  if (typeof lead.userRatingCount === 'number' && Number.isFinite(lead.userRatingCount)) {
    payload.userRatingCount = Math.max(0, Math.round(lead.userRatingCount));
  }
  if (typeof lead.monthlyRetainerValue === 'number' && Number.isFinite(lead.monthlyRetainerValue)) {
    payload.monthlyRetainerValue = Math.max(0, Math.min(100000, Math.round(lead.monthlyRetainerValue)));
  }
  if (safeSources.length > 0) {
    payload.verifiedSources = safeSources;
  }

  return payload;
}

function buildLeadRepairPayload(
  existingData: Record<string, unknown> | undefined,
  updates: Partial<Lead>,
  ownerUid: string,
  docId: string
) {
  const base = (existingData || {}) as Partial<Lead> & { createdAt?: unknown };
  const merged: Lead = {
    id: docId,
    placeId: (updates.placeId !== undefined ? updates.placeId : base.placeId) || undefined,
    companyName: (updates.companyName !== undefined ? updates.companyName : base.companyName) || 'Local Business',
    ownerName: (updates.ownerName !== undefined ? updates.ownerName : base.ownerName) || 'Owner / Principal',
    ownerTitle: (updates.ownerTitle !== undefined ? updates.ownerTitle : base.ownerTitle) || 'Owner',
    email: (updates.email !== undefined ? updates.email : base.email) || '',
    phone: (updates.phone !== undefined ? updates.phone : base.phone) || '',
    website: (updates.website !== undefined ? updates.website : base.website) || '',
    contactUrl: (updates.contactUrl !== undefined ? updates.contactUrl : base.contactUrl) || '',
    address: (updates.address !== undefined ? updates.address : base.address) || '',
    googleMapsUrl: (updates.googleMapsUrl !== undefined ? updates.googleMapsUrl : base.googleMapsUrl) || '',
    directoryUrl: (updates.directoryUrl !== undefined ? updates.directoryUrl : base.directoryUrl) || '',
    linkedinUrl: (updates.linkedinUrl !== undefined ? updates.linkedinUrl : base.linkedinUrl) || '',
    facebookUrl: (updates.facebookUrl !== undefined ? updates.facebookUrl : base.facebookUrl) || '',
    instagramUrl: (updates.instagramUrl !== undefined ? updates.instagramUrl : base.instagramUrl) || '',
    city: (updates.city !== undefined ? updates.city : base.city) || 'Orlando',
    state: (updates.state !== undefined ? updates.state : base.state) || 'FL',
    specialty:
      ((updates.specialty !== undefined ? updates.specialty : base.specialty) as ConstructionSpecialty) ||
      ConstructionSpecialty.LOCAL_SERVICE,
    serviceFocus: (updates.serviceFocus !== undefined ? updates.serviceFocus : base.serviceFocus) || undefined,
    employeeCount:
      typeof (updates.employeeCount !== undefined ? updates.employeeCount : base.employeeCount) === 'number'
        ? Number(updates.employeeCount !== undefined ? updates.employeeCount : base.employeeCount)
        : 5,
    estimatedRevenue:
      (updates.estimatedRevenue !== undefined ? updates.estimatedRevenue : base.estimatedRevenue) || '$500k - $1.5M',
    bookkeepingSystem:
      (updates.bookkeepingSystem !== undefined ? updates.bookkeepingSystem : base.bookkeepingSystem) ||
      'QuickBooks Online',
    rating: updates.rating !== undefined ? updates.rating : base.rating,
    userRatingCount: updates.userRatingCount !== undefined ? updates.userRatingCount : base.userRatingCount,
    monthlyRetainerValue:
      updates.monthlyRetainerValue !== undefined ? updates.monthlyRetainerValue : base.monthlyRetainerValue,
    isVerified: Boolean(
      (updates.isVerified !== undefined ? updates.isVerified : base.isVerified) ?? true
    ),
    saved: true,
    verifiedSources: Array.isArray(updates.verifiedSources)
      ? updates.verifiedSources
      : Array.isArray(base.verifiedSources)
        ? base.verifiedSources
        : [],
    painPoints: Array.isArray(updates.painPoints)
      ? updates.painPoints
      : Array.isArray(base.painPoints)
        ? base.painPoints
        : [],
    notes: (updates.notes !== undefined ? updates.notes : base.notes) || '',
    status: (updates.status !== undefined ? updates.status : base.status) || LeadStatus.DRAFT,
    createdAt: new Date().toISOString(),
  };

  const payload = buildLeadCreatePayload(merged, ownerUid, docId);
  const existingCreatedAt = existingData?.createdAt as { toDate?: () => Date } | undefined;
  if (
    existingCreatedAt instanceof Timestamp ||
    (existingCreatedAt && typeof existingCreatedAt.toDate === 'function')
  ) {
    payload.createdAt = existingData?.createdAt;
  }
  return payload;
}

function readStoredLeads(key: string): Lead[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeSetLocalStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore localStorage quota overflow so IndexedDB & Firestore sync never stall
  }
}

let pendingIdbPersistTimer: ReturnType<typeof setTimeout> | null = null;
let latestLeadsToPersist: Lead[] | null = null;

function persistLeadsCache(items: Lead[]): void {
  latestLeadsToPersist = items;
  if (pendingIdbPersistTimer) {
    clearTimeout(pendingIdbPersistTimer);
  }
  pendingIdbPersistTimer = setTimeout(() => {
    pendingIdbPersistTimer = null;
    const snapshot = latestLeadsToPersist;
    if (!snapshot) return;
    void saveLeadsToIdb(LOCAL_LEADS_KEY, snapshot);
    // Avoid expensive synchronous 5MB+ JSON.stringify & QuotaExceededError thrash on large pipelines
    try {
      if (snapshot.length <= 500) {
        safeSetLocalStorage(LOCAL_LEADS_KEY, JSON.stringify(snapshot));
      } else {
        const compactSlice: Lead[] = [];
        for (let i = 0; i < snapshot.length && compactSlice.length < 750; i += 1) {
          const item = snapshot[i];
          if (item && hasLeadEmail(item)) {
            compactSlice.push(compactEmailLeadRecord(item));
          }
        }
        if (compactSlice.length < 750) {
          for (let i = 0; i < snapshot.length && compactSlice.length < 750; i += 1) {
            const item = snapshot[i];
            if (item && !hasLeadEmail(item)) {
              compactSlice.push(compactEmailLeadRecord(item));
            }
          }
        }
        safeSetLocalStorage(LOCAL_LEADS_KEY, JSON.stringify(compactSlice));
      }
    } catch {
      // IndexedDB holds the complete lossless cache
    }
  }, 320);
}

function isFirestoreQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = String((err as any)?.code || '');
  return (
    code === 'resource-exhausted' ||
    /resource[-_ ]exhausted|quota exceeded|free daily/i.test(msg)
  );
}

const VALID_SAVED_LEAD_KEYS = new Set([
  'id', 'ownerUid', 'placeId', 'companyName', 'ownerName', 'ownerTitle',
  'email', 'phone', 'website', 'contactUrl', 'address', 'googleMapsUrl', 'directoryUrl',
  'linkedinUrl', 'facebookUrl', 'instagramUrl',
  'city', 'state', 'specialty', 'serviceFocus', 'employeeCount', 'estimatedRevenue',
  'bookkeepingSystem', 'rating', 'userRatingCount', 'monthlyRetainerValue',
  'isVerified', 'saved', 'verifiedSources', 'painPoints', 'notes',
  'status', 'createdAt', 'updatedAt',
]);

const VALID_LEAD_STATUS_SET = new Set<string>(Object.values(LeadStatus));

function isCloudDocValidForPartialUpdate(
  existingData: Record<string, any> | undefined,
  uid: string,
  docId: string
): boolean {
  if (!existingData) return false;
  if (existingData.id !== docId || existingData.ownerUid !== uid) return false;
  if (!(existingData.createdAt instanceof Timestamp)) return false;
  if (typeof existingData.companyName !== 'string' || existingData.companyName.length < 1 || existingData.companyName.length > 200) return false;
  if (typeof existingData.ownerName !== 'string' || existingData.ownerName.length < 1 || existingData.ownerName.length > 120) return false;
  if (typeof existingData.ownerTitle !== 'string' || existingData.ownerTitle.length < 1 || existingData.ownerTitle.length > 80) return false;
  if (typeof existingData.email !== 'string' || existingData.email.length > 160) return false;
  if (typeof existingData.phone !== 'string' || existingData.phone.length > 40) return false;
  if (typeof existingData.city !== 'string' || existingData.city.length < 1 || existingData.city.length > 100) return false;
  if (typeof existingData.state !== 'string' || existingData.state.length < 2 || existingData.state.length > 40) return false;
  if (typeof existingData.specialty !== 'string' || existingData.specialty.length < 1 || existingData.specialty.length > 80) return false;
  if (typeof existingData.employeeCount !== 'number' || existingData.employeeCount < 0 || existingData.employeeCount > 100000) return false;
  if (typeof existingData.estimatedRevenue !== 'string' || existingData.estimatedRevenue.length < 1 || existingData.estimatedRevenue.length > 80) return false;
  if (typeof existingData.bookkeepingSystem !== 'string' || existingData.bookkeepingSystem.length < 1 || existingData.bookkeepingSystem.length > 80) return false;
  if (!VALID_LEAD_STATUS_SET.has(String(existingData.status || ''))) return false;
  if (
    !Array.isArray(existingData.painPoints) ||
    existingData.painPoints.length < 1 ||
    existingData.painPoints.length > 5 ||
    typeof existingData.painPoints[0] !== 'string' ||
    existingData.painPoints[0].length < 1 ||
    existingData.painPoints[0].length > 500
  ) {
    return false;
  }
  const optionalStrings: Array<[string, number]> = [
    ['placeId', 256], ['website', 400], ['contactUrl', 400], ['address', 300],
    ['googleMapsUrl', 500], ['directoryUrl', 500], ['linkedinUrl', 400],
    ['facebookUrl', 400], ['instagramUrl', 400], ['serviceFocus', 100], ['notes', 4000],
  ];
  for (const [k, maxLen] of optionalStrings) {
    if (k in existingData && (typeof existingData[k] !== 'string' || existingData[k].length > maxLen)) {
      return false;
    }
  }
  if (
    'rating' in existingData &&
    existingData.rating !== null &&
    (typeof existingData.rating !== 'number' || !Number.isFinite(existingData.rating) || existingData.rating < 0 || existingData.rating > 5)
  ) {
    return false;
  }
  if (
    'userRatingCount' in existingData &&
    existingData.userRatingCount !== null &&
    (typeof existingData.userRatingCount !== 'number' || !Number.isFinite(existingData.userRatingCount) || existingData.userRatingCount < 0)
  ) {
    return false;
  }
  if (
    'monthlyRetainerValue' in existingData &&
    existingData.monthlyRetainerValue !== null &&
    (typeof existingData.monthlyRetainerValue !== 'number' ||
      !Number.isFinite(existingData.monthlyRetainerValue) ||
      existingData.monthlyRetainerValue < 0 ||
      existingData.monthlyRetainerValue > 100000)
  ) {
    return false;
  }
  if ('isVerified' in existingData && typeof existingData.isVerified !== 'boolean') return false;
  if ('saved' in existingData && typeof existingData.saved !== 'boolean') return false;
  if ('verifiedSources' in existingData) {
    const vs = existingData.verifiedSources;
    if (!Array.isArray(vs) || vs.length > 8) return false;
    if (vs.length > 0 && (typeof vs[0] !== 'string' || vs[0].length < 1 || vs[0].length > 100)) return false;
  }
  for (const k of Object.keys(existingData)) {
    if (!VALID_SAVED_LEAD_KEYS.has(k)) return false;
  }
  return true;
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local-only');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(null);
  const [gmailReadAccessToken, setGmailReadAccessToken] = useState<string | null>(null);
  const [gmailSenderEmail, setGmailSenderEmail] = useState<string | null>(null);
  const [syncDiagnostics, setSyncDiagnostics] = useState<SyncDiagnostics>(() => {
    const initialLocal = readStoredLeads(LOCAL_LEADS_KEY);
    return {
      localCount: initialLocal.length,
      cloudCount: 0,
      localEmailCount: initialLocal.filter(hasLeadEmail).length,
      cloudEmailCount: 0,
      unsyncedToCloudCount: 0,
      uploadedCount: 0,
      skippedCount: 0,
      lastError: null,
      currentHost: typeof window !== 'undefined' ? window.location.host : '',
    };
  });

  const [leads, setLeads] = useState<Lead[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_LEADS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const leadsRef = useRef<Lead[]>(leads);
  useEffect(() => {
    leadsRef.current = leads;
  }, [leads]);

  const cloudRawMapRef = useRef<Map<string, Record<string, any>>>(new Map());
  const pendingEmailPatchesRef = useRef<Map<string, Lead>>(new Map());
  const autoPushedSignatureRef = useRef<Set<string>>(new Set());
  const autoPushInFlightRef = useRef<boolean>(false);
  const manualSyncInFlightRef = useRef<boolean>(false);
  const syncCancelRequestedRef = useRef<boolean>(false);
  const templatesLoadedRef = useRef<boolean>(false);
  useEffect(() => {
    const seed = new Map<string, Lead>();
    [...readDiscoveredEmailLeads(), ...readStoredLeads(LOCAL_LEADS_SAFETY_BACKUP_KEY)].forEach((l) => {
      if (l?.id && (hasLeadEmail(l) || isRealOwnerName(l.ownerName))) {
        const docId = sanitizeDocId(l.id, 'lead');
        seed.set(docId, { ...l, id: docId });
      }
    });
    pendingEmailPatchesRef.current = seed;

    // Hydrate from lossless IndexedDB mirror if it holds more leads or discovered emails than compacted localStorage
    void readLeadsFromIdb(LOCAL_LEADS_KEY).then((idbLeads) => {
      if (!Array.isArray(idbLeads) || idbLeads.length === 0) return;
      idbLeads.forEach((item) => {
        if (item?.id && (hasLeadEmail(item) || isRealOwnerName(item.ownerName))) {
          const docId = sanitizeDocId(item.id, 'lead');
          if (!pendingEmailPatchesRef.current.has(docId)) {
            pendingEmailPatchesRef.current.set(docId, compactEmailLeadRecord(item));
          }
        }
      });
      setLeads((prev) => {
        if (prev.length === 0) {
          leadsRef.current = idbLeads;
          return idbLeads;
        }
        const prevMap = new Map<string, Lead>(prev.map((l) => [l.id, l]));
        let changed = false;
        const merged = [...prev];
        for (const idbItem of idbLeads) {
          if (!idbItem?.id) continue;
          const existing = prevMap.get(idbItem.id);
          if (!existing) {
            merged.push(idbItem);
            prevMap.set(idbItem.id, idbItem);
            changed = true;
          } else if (!hasLeadEmail(existing) && hasLeadEmail(idbItem)) {
            const idx = merged.findIndex((x) => x.id === existing.id);
            if (idx >= 0) {
              merged[idx] = mergeRicherLeadFields(existing, idbItem);
              changed = true;
            }
          }
        }
        if (!changed) return prev;
        leadsRef.current = merged;
        return merged;
      });
    });
  }, []);

  const profileEnsuredUidRef = useRef<string | null>(null);

  const [customTemplates, setCustomTemplates] = useState<Template[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_TEMPLATES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [activities, setActivities] = useState<OutreachActivity[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_ACTIVITIES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [senderProfile, setSenderProfile] = useState<SenderProfile>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_SENDER_PROFILE_KEY);
      if (raw) {
        return { ...DEFAULT_SENDER_PROFILE, ...JSON.parse(raw) };
      }
    } catch {
      // ignore parse errors
    }
    return DEFAULT_SENDER_PROFILE;
  });

  const ensureUserProfile = useCallback(async (firebaseUser: User, force = false) => {
    if (!force && profileEnsuredUidRef.current === firebaseUser.uid) {
      return;
    }
    const userPath = `users/${firebaseUser.uid}`;
    const userRef = doc(db, 'users', firebaseUser.uid);
    let snap;
    try {
      snap = await withTimeout(
        getDoc(userRef),
        8000,
        'Could not reach Cloud profile within 8 seconds.'
      );
    } catch (error) {
      if (isFirestoreTimeoutOrUnavailableError(error) || isFirestoreQuotaError(error)) {
        throw error;
      }
      handleFirestoreError(error, OperationType.GET, userPath);
    }
    if (!snap.exists()) {
      let localProfile = DEFAULT_SENDER_PROFILE;
      try {
        const raw = localStorage.getItem(LOCAL_SENDER_PROFILE_KEY);
        if (raw) localProfile = { ...DEFAULT_SENDER_PROFILE, ...JSON.parse(raw) };
      } catch {
        // ignore
      }

      try {
        await withTimeout(
          setDoc(userRef, {
            uid: firebaseUser.uid,
            displayName: clampStr(firebaseUser.displayName || firebaseUser.email?.split('@')[0], 120, 'Workspace Owner'),
            photoURL: clampStr(firebaseUser.photoURL || '', 500),
            senderName: clampStr(localProfile.senderName || DEFAULT_SENDER_PROFILE.senderName, 120),
            senderEmail: clampStr(localProfile.senderEmail || firebaseUser.email || DEFAULT_SENDER_PROFILE.senderEmail, 160),
            firmName: clampStr(localProfile.firmName, 160, DEFAULT_SENDER_PROFILE.firmName),
            senderTitle: clampStr(localProfile.senderTitle, 100, DEFAULT_SENDER_PROFILE.senderTitle),
            senderPhone: clampStr(localProfile.senderPhone, 40, ''),
            bookingLink: clampStr(localProfile.bookingLink || DEFAULT_SENDER_PROFILE.bookingLink, 400, ''),
            portfolioUrl: clampStr(localProfile.portfolioUrl || DEFAULT_SENDER_PROFILE.portfolioUrl, 400, ''),
            upworkUrl: clampStr(localProfile.upworkUrl || DEFAULT_SENDER_PROFILE.upworkUrl, 400, ''),
            linkedinProfileUrl: clampStr(localProfile.linkedinProfileUrl || DEFAULT_SENDER_PROFILE.linkedinProfileUrl, 400, ''),
            defaultServiceFocus: clampStr(localProfile.defaultServiceFocus, 100, DEFAULT_SENDER_PROFILE.defaultServiceFocus),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          8000,
          'Could not save Cloud profile within 8 seconds.'
        );
      } catch (error) {
        if (isFirestoreTimeoutOrUnavailableError(error) || isFirestoreQuotaError(error)) {
          throw error;
        }
        handleFirestoreError(error, OperationType.WRITE, userPath);
      }
    }
    profileEnsuredUidRef.current = firebaseUser.uid;
  }, []);

  // Fast chunked migration of any locally saved items when user signs in or taps Push Now
  const migrateLocalDataToCloud = useCallback(
    async (
      uid: string,
      extraInMemoryLeads: Lead[] = [],
      options: { forceCloudRead?: boolean } = {}
    ): Promise<SyncDiagnostics> => {
      const currentHost = typeof window !== 'undefined' ? window.location.host : '';
      let uploadedCount = 0;
      let skippedCount = 0;
      let lastError: string | null = null;
      let localCount = 0;
      let cloudCount = 0;
      let localEmailCount = 0;
      let cloudEmailCount = 0;

      try {
        const cachedOwner = localStorage.getItem(LOCAL_OWNER_UID_KEY);
        const allowLocalMerge = !cachedOwner || cachedOwner === 'guest' || cachedOwner === uid;

        const existingCloudMap = new Map<string, Record<string, any>>();
        const existingCloudByPlaceId = new Map<string, string>();
        const existingCloudByCompanyKey = new Map<string, string>();

        // Reuse live onSnapshot raw docs to avoid burning 3,220 duplicate read units on every push click
        if (!options.forceCloudRead && cloudRawMapRef.current.size > 0) {
          cloudRawMapRef.current.forEach((data, docId) => {
            existingCloudMap.set(docId, data);
          });
        } else {
          setSyncProgress({ active: true, done: 0, total: 0, label: 'Reading Cloud DB...' });
          const existingSnap = await withTimeout(
            getDocs(
              query(collection(db, 'users', uid, 'leads'), where('ownerUid', '==', uid))
            ),
            12000,
            'Reading Cloud leads timed out. Check your internet connection or Firestore quota.'
          );
          existingSnap.docs.forEach((d) => {
            const data = d.data();
            existingCloudMap.set(d.id, data);
            cloudRawMapRef.current.set(d.id, data);
          });
        }

        existingCloudMap.forEach((data, docId) => {
          if (typeof data.email === 'string' && data.email.trim()) {
            cloudEmailCount += 1;
          }
          if (typeof data.placeId === 'string' && data.placeId.trim()) {
            existingCloudByPlaceId.set(data.placeId.trim(), docId);
          }
          const ck = buildCompanyLocationKey({
            companyName: String(data.companyName || ''),
            city: String(data.city || ''),
            state: String(data.state || ''),
          });
          if (ck && !existingCloudByCompanyKey.has(ck)) {
            existingCloudByCompanyKey.set(ck, docId);
          }
        });
        const existingIds = new Set(existingCloudMap.keys());
        cloudCount = existingIds.size;

        if (allowLocalMerge) {
          const primaryLocal = readStoredLeads(LOCAL_LEADS_KEY);
          const safetyBackup = readStoredLeads(LOCAL_LEADS_SAFETY_BACKUP_KEY);
          const discoveredBridge = readDiscoveredEmailLeads();
          const pendingPatches: Lead[] = [...pendingEmailPatchesRef.current.values()];
          const idbLocal = await readLeadsFromIdb(LOCAL_LEADS_KEY);
          const combinedLocal = [
            ...primaryLocal,
            ...idbLocal,
            ...safetyBackup,
            ...discoveredBridge,
            ...pendingPatches,
            ...extraInMemoryLeads,
          ];

          const uniqueLocalMap = new Map<string, Lead>();
          for (const item of combinedLocal) {
            if (!item || typeof item !== 'object' || !item.companyName) continue;
            const docId = sanitizeDocId(item.id || `lead_${uniqueLocalMap.size}`, 'lead');
            const prev = uniqueLocalMap.get(docId);
            if (!prev) {
              uniqueLocalMap.set(docId, { ...item, id: docId });
            } else {
              uniqueLocalMap.set(docId, mergeRicherLeadFields(prev, item));
            }
          }

          localCount = uniqueLocalMap.size;
          localEmailCount = Array.from(uniqueLocalMap.values()).filter(hasLeadEmail).length;
          const pendingToUpload: Array<{ docId: string; lead: Lead }> = [];
          const pendingToUpgradeMap = new Map<
            string,
            { docId: string; patch: Record<string, unknown>; fullLead: Lead }
          >();

          for (const [docId, lead] of uniqueLocalMap.entries()) {
            const ck = buildCompanyLocationKey(lead);
            const matchedCloudId = existingCloudMap.has(docId)
              ? docId
              : (lead.placeId ? existingCloudByPlaceId.get(lead.placeId.trim()) : undefined) ||
                (ck ? existingCloudByCompanyKey.get(ck) : undefined);

            if (!matchedCloudId) {
              pendingToUpload.push({ docId, lead });
            } else {
              const existingCloud = existingCloudMap.get(matchedCloudId)!;
              const prevEntry = pendingToUpgradeMap.get(matchedCloudId);
              const upgradePatch: Record<string, unknown> = { ...(prevEntry?.patch || {}) };
              if (!String(existingCloud.email || '').trim() && hasLeadEmail(lead)) {
                upgradePatch.email = clampStr(lead.email, 160, '');
              }
              if (!isRealOwnerName(existingCloud.ownerName) && isRealOwnerName(lead.ownerName)) {
                upgradePatch.ownerName = nonEmptyClamp(lead.ownerName, 120, 'Owner / Principal');
                upgradePatch.ownerTitle = nonEmptyClamp(lead.ownerTitle, 80, 'Owner');
              }
              if (!String(existingCloud.linkedinUrl || '').trim() && lead.linkedinUrl?.trim()) {
                upgradePatch.linkedinUrl = clampStr(lead.linkedinUrl, 400, '');
              }
              if (!String(existingCloud.facebookUrl || '').trim() && lead.facebookUrl?.trim()) {
                upgradePatch.facebookUrl = clampStr(lead.facebookUrl, 400, '');
              }
              if (!String(existingCloud.instagramUrl || '').trim() && lead.instagramUrl?.trim()) {
                upgradePatch.instagramUrl = clampStr(lead.instagramUrl, 400, '');
              }
              if (!String(existingCloud.contactUrl || '').trim() && lead.contactUrl?.trim()) {
                upgradePatch.contactUrl = clampStr(lead.contactUrl, 400, '');
              }
              if (Object.keys(upgradePatch).length > 0) {
                upgradePatch.updatedAt = serverTimestamp();
                pendingToUpgradeMap.set(matchedCloudId, {
                  docId: matchedCloudId,
                  patch: upgradePatch,
                  fullLead: prevEntry ? mergeRicherLeadFields(prevEntry.fullLead, lead) : lead,
                });
              }
            }
          }
          const pendingToUpgrade = Array.from(pendingToUpgradeMap.values());
          const totalWork = pendingToUpload.length + pendingToUpgrade.length;

          const pushLiveProgress = (labelPrefix = 'Pushing') => {
            const done = uploadedCount + skippedCount;
            if (totalWork > 0) {
              setSyncProgress({
                active: true,
                done: Math.min(done, totalWork),
                total: totalWork,
                label: `${labelPrefix} ${Math.min(done, totalWork)} / ${totalWork}...`,
              });
            }
            setSyncDiagnostics({
              localCount,
              cloudCount: existingIds.size + Math.max(0, pendingToUpload.length - skippedCount),
              localEmailCount,
              cloudEmailCount,
              unsyncedToCloudCount: Math.max(0, localEmailCount - cloudEmailCount),
              uploadedCount,
              skippedCount,
              lastError,
              currentHost,
            });
          };

          if (totalWork > 0) {
            setSyncProgress({
              active: true,
              done: 0,
              total: totalWork,
              label: `Pushing 0 / ${totalWork}...`,
            });
          }

          let haltSync = false;
          const CHUNK_SIZE = 25;
          const BATCH_TIMEOUT_MS = 10000;
          const DOC_TIMEOUT_MS = 6000;

          const formatFatalReason = (err: unknown): string => {
            if (isFirestoreQuotaError(err)) {
              return 'Firestore daily free-tier write quota exceeded (resets midnight Pacific). Your leads are safe in this browser — export Backup (.json) if moving devices today.';
            }
            if (isFirestoreTimeoutOrUnavailableError(err)) {
              return 'Cloud write timed out (Firestore connection stalled or throttled). Your leads are safe in this browser — try again in a moment or use Backup (.json).';
            }
            return err instanceof Error ? err.message : String(err);
          };

          for (let i = 0; i < pendingToUpload.length && !haltSync; i += CHUNK_SIZE) {
            if (syncCancelRequestedRef.current) {
              haltSync = true;
              skippedCount += pendingToUpload.length - i + pendingToUpgrade.length;
              lastError = 'Sync stopped by user. Already uploaded batches remain saved in Cloud.';
              break;
            }
            const chunk = pendingToUpload.slice(i, i + CHUNK_SIZE);
            try {
              const batch = writeBatch(db);
              for (const { docId, lead } of chunk) {
                const leadRef = doc(db, 'users', uid, 'leads', docId);
                batch.set(leadRef, buildLeadCreatePayload(lead, uid, docId));
              }
              await withTimeout(
                batch.commit(),
                BATCH_TIMEOUT_MS,
                'Batch upload took longer than 10 seconds.'
              );
              uploadedCount += chunk.length;
              chunk.forEach(({ docId, lead }) => {
                if (hasLeadEmail(lead)) cloudEmailCount += 1;
                cloudRawMapRef.current.set(docId, {
                  ...lead,
                  id: docId,
                  ownerUid: uid,
                  createdAt: Timestamp.now(),
                });
                pendingEmailPatchesRef.current.delete(docId);
              });
              pushLiveProgress();
            } catch (batchErr: unknown) {
              if (
                isFirestoreQuotaError(batchErr) ||
                isFirestoreTimeoutOrUnavailableError(batchErr)
              ) {
                haltSync = true;
                skippedCount += pendingToUpload.length - i + pendingToUpgrade.length;
                lastError = formatFatalReason(batchErr);
                pushLiveProgress('Stopped');
                break;
              }
              let consecutiveFatal = 0;
              const PARALLEL_GROUP = 5;
              for (let j = 0; j < chunk.length && !haltSync; j += PARALLEL_GROUP) {
                if (syncCancelRequestedRef.current) {
                  haltSync = true;
                  skippedCount += (chunk.length - j) + (pendingToUpload.length - i - chunk.length) + pendingToUpgrade.length;
                  lastError = 'Sync stopped by user.';
                  break;
                }
                const group = chunk.slice(j, j + PARALLEL_GROUP);
                await Promise.all(
                  group.map(async ({ docId, lead }) => {
                    try {
                      await withTimeout(
                        setDoc(doc(db, 'users', uid, 'leads', docId), buildLeadCreatePayload(lead, uid, docId)),
                        DOC_TIMEOUT_MS,
                        'Lead upload timed out.'
                      );
                      uploadedCount += 1;
                      consecutiveFatal = 0;
                      if (hasLeadEmail(lead)) cloudEmailCount += 1;
                      cloudRawMapRef.current.set(docId, {
                        ...lead,
                        id: docId,
                        ownerUid: uid,
                        createdAt: Timestamp.now(),
                      });
                      pendingEmailPatchesRef.current.delete(docId);
                    } catch (itemErr: unknown) {
                      if (
                        isFirestoreQuotaError(itemErr) ||
                        isFirestoreTimeoutOrUnavailableError(itemErr)
                      ) {
                        haltSync = true;
                        lastError = formatFatalReason(itemErr);
                      } else {
                        consecutiveFatal += 1;
                        if (!lastError) {
                          lastError = itemErr instanceof Error ? itemErr.message : String(itemErr);
                        }
                        if (isFirestorePermissionError(itemErr) && consecutiveFatal >= 3) {
                          haltSync = true;
                          lastError = `Cloud rejected writes (${itemErr instanceof Error ? itemErr.message : 'permission-denied'}).`;
                        }
                      }
                      skippedCount += 1;
                      console.warn('Skipped local lead during cloud sync:', docId, itemErr);
                    }
                  })
                );
                pushLiveProgress();
                if (haltSync && j + PARALLEL_GROUP < chunk.length) {
                  skippedCount += (chunk.length - (j + PARALLEL_GROUP)) + (pendingToUpload.length - i - chunk.length) + pendingToUpgrade.length;
                }
              }
            }
          }

          const UPGRADE_CHUNK_SIZE = 25;
          for (let i = 0; i < pendingToUpgrade.length && !haltSync; i += UPGRADE_CHUNK_SIZE) {
            if (syncCancelRequestedRef.current) {
              haltSync = true;
              skippedCount += pendingToUpgrade.length - i;
              lastError = 'Sync stopped by user. Already uploaded batches remain saved in Cloud.';
              break;
            }
            const chunk = pendingToUpgrade.slice(i, i + UPGRADE_CHUNK_SIZE);
            try {
              const batch = writeBatch(db);
              for (const { docId, patch } of chunk) {
                const leadRef = doc(db, 'users', uid, 'leads', docId);
                const existingCloud = existingCloudMap.get(docId);
                if (isCloudDocValidForPartialUpdate(existingCloud, uid, docId)) {
                  batch.update(leadRef, patch);
                } else {
                  const { updatedAt: _u, ...partialUpdates } = patch;
                  batch.set(
                    leadRef,
                    buildLeadRepairPayload(existingCloud, partialUpdates as Partial<Lead>, uid, docId)
                  );
                }
              }
              await withTimeout(
                batch.commit(),
                BATCH_TIMEOUT_MS,
                'Batch update took longer than 10 seconds.'
              );
              uploadedCount += chunk.length;
              chunk.forEach(({ docId, patch }) => {
                const existingCloud = existingCloudMap.get(docId);
                if (existingCloud) {
                  if (!String(existingCloud.email || '').trim() && typeof patch.email === 'string' && patch.email.trim()) {
                    cloudEmailCount += 1;
                    existingCloud.email = patch.email;
                  }
                  Object.assign(existingCloud, patch);
                  cloudRawMapRef.current.set(docId, existingCloud);
                }
                pendingEmailPatchesRef.current.delete(docId);
              });
              pushLiveProgress();
            } catch (batchErr: unknown) {
              if (
                isFirestoreQuotaError(batchErr) ||
                isFirestoreTimeoutOrUnavailableError(batchErr)
              ) {
                haltSync = true;
                skippedCount += pendingToUpgrade.length - i;
                lastError = formatFatalReason(batchErr);
                pushLiveProgress('Stopped');
                break;
              }
              let consecutiveFatal = 0;
              const PARALLEL_GROUP = 5;
              for (let j = 0; j < chunk.length && !haltSync; j += PARALLEL_GROUP) {
                if (syncCancelRequestedRef.current) {
                  haltSync = true;
                  skippedCount += (chunk.length - j) + (pendingToUpgrade.length - i - chunk.length);
                  lastError = 'Sync stopped by user.';
                  break;
                }
                const group = chunk.slice(j, j + PARALLEL_GROUP);
                await Promise.all(
                  group.map(async ({ docId, patch }) => {
                    const leadRef = doc(db, 'users', uid, 'leads', docId);
                    try {
                      await withTimeout(
                        updateDoc(leadRef, patch),
                        DOC_TIMEOUT_MS,
                        'Lead update timed out.'
                      );
                      uploadedCount += 1;
                      consecutiveFatal = 0;
                      const existingCloud = existingCloudMap.get(docId);
                      if (existingCloud) {
                        if (!String(existingCloud.email || '').trim() && typeof patch.email === 'string' && patch.email.trim()) {
                          cloudEmailCount += 1;
                          existingCloud.email = patch.email;
                        }
                        Object.assign(existingCloud, patch);
                        cloudRawMapRef.current.set(docId, existingCloud);
                      }
                      pendingEmailPatchesRef.current.delete(docId);
                    } catch (firstErr: unknown) {
                      if (
                        isFirestoreQuotaError(firstErr) ||
                        isFirestoreTimeoutOrUnavailableError(firstErr)
                      ) {
                        haltSync = true;
                        lastError = formatFatalReason(firstErr);
                        skippedCount += 1;
                        return;
                      }
                      try {
                        const { updatedAt: _u, ...partialUpdates } = patch;
                        await withTimeout(
                          setDoc(
                            leadRef,
                            buildLeadRepairPayload(existingCloudMap.get(docId), partialUpdates as Partial<Lead>, uid, docId)
                          ),
                          DOC_TIMEOUT_MS,
                          'Lead repair write timed out.'
                        );
                        uploadedCount += 1;
                        consecutiveFatal = 0;
                        const existingCloud = existingCloudMap.get(docId);
                        if (existingCloud) {
                          if (!String(existingCloud.email || '').trim() && typeof patch.email === 'string' && patch.email.trim()) {
                            cloudEmailCount += 1;
                            existingCloud.email = patch.email;
                          }
                          Object.assign(existingCloud, partialUpdates);
                          cloudRawMapRef.current.set(docId, existingCloud);
                        }
                        pendingEmailPatchesRef.current.delete(docId);
                      } catch (upgradeErr: unknown) {
                        if (
                          isFirestoreQuotaError(upgradeErr) ||
                          isFirestoreTimeoutOrUnavailableError(upgradeErr)
                        ) {
                          haltSync = true;
                          lastError = formatFatalReason(upgradeErr);
                        } else {
                          consecutiveFatal += 1;
                          if (!lastError) {
                            lastError = upgradeErr instanceof Error ? upgradeErr.message : String(upgradeErr);
                          }
                          if (isFirestorePermissionError(upgradeErr) && consecutiveFatal >= 3) {
                            haltSync = true;
                            lastError = `Cloud rejected lead updates (${upgradeErr instanceof Error ? upgradeErr.message : 'permission-denied'}).`;
                          }
                        }
                        skippedCount += 1;
                        console.warn('Skipped local lead upgrade during cloud sync:', docId, upgradeErr);
                      }
                    }
                  })
                );
                pushLiveProgress();
                if (haltSync && j + PARALLEL_GROUP < chunk.length) {
                  skippedCount += (chunk.length - (j + PARALLEL_GROUP)) + (pendingToUpgrade.length - i - chunk.length);
                }
              }
            }
          }

          cloudCount = existingIds.size + Math.max(0, pendingToUpload.length - skippedCount);
          if (skippedCount === 0 && !lastError && pendingToUpload.length + pendingToUpgrade.length > 0) {
            try {
              localStorage.removeItem(LOCAL_LEADS_SAFETY_BACKUP_KEY);
            } catch {
              // ignore
            }
          }
        }

        if (allowLocalMerge && !syncCancelRequestedRef.current && !lastError && !templatesLoadedRef.current) {
          const rawLocalTemplates = localStorage.getItem(LOCAL_TEMPLATES_KEY);
          if (rawLocalTemplates) {
            const parsedTemplates: Template[] = JSON.parse(rawLocalTemplates);
            if (Array.isArray(parsedTemplates) && parsedTemplates.length > 0) {
              const existingTplSnap = await withTimeout(
                getDocs(
                  query(collection(db, 'users', uid, 'templates'), where('ownerUid', '==', uid))
                ),
                8000,
                'Template check timed out.'
              );
              const existingTplIds = new Set(existingTplSnap.docs.map((d) => d.id));
              for (const tpl of parsedTemplates) {
                const docId = sanitizeDocId(tpl.id, 'tpl');
                if (!existingTplIds.has(docId)) {
                  const tplRef = doc(db, 'users', uid, 'templates', docId);
                  const payload: Record<string, unknown> = {
                    id: docId,
                    ownerUid: uid,
                    name: nonEmptyClamp(tpl.name, 160, 'Custom Template'),
                    subject: nonEmptyClamp(tpl.subject, 240, 'Quick accounting question'),
                    emailBody: nonEmptyClamp(tpl.emailBody, 6000, 'Hi {ownerName},'),
                    linkedinMessage: clampStr(tpl.linkedinMessage, 2000, ''),
                    isDefault: false,
                    description: clampStr(tpl.description, 500, ''),
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  };
                  if (tpl.specialtyFocus) {
                    payload.specialtyFocus = clampStr(tpl.specialtyFocus, 80);
                  }
                  if (tpl.serviceFocus) {
                    payload.serviceFocus = clampStr(tpl.serviceFocus, 100);
                  }
                  await withTimeout(setDoc(tplRef, payload), 6000, 'Template upload timed out.');
                }
              }
            }
          }
        }
      } catch (err: unknown) {
        if (isFirestoreQuotaError(err)) {
          lastError =
            'Firestore daily free-tier quota exceeded (resets midnight Pacific). Your leads are safe in this browser — export Backup (.json) if moving to another device today.';
        } else if (isFirestoreTimeoutOrUnavailableError(err)) {
          lastError =
            'Cloud sync timed out (Firestore connection stalled or throttled). Your leads remain safe in this browser — try again shortly or use Backup (.json).';
        } else {
          lastError = err instanceof Error ? err.message : String(err);
        }
        console.warn('Local migration check skipped or partially completed:', err);
      }

      const diagnostics: SyncDiagnostics = {
        localCount,
        cloudCount,
        localEmailCount,
        cloudEmailCount,
        unsyncedToCloudCount: Math.max(0, localEmailCount - cloudEmailCount, skippedCount),
        uploadedCount,
        skippedCount,
        lastError,
        currentHost,
      };
      setSyncDiagnostics(diagnostics);
      setSyncProgress(null);
      return diagnostics;
    },
    []
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setSyncStatus('connecting');
        setUser(firebaseUser);
        setAuthReady(true);

        try {
          await ensureUserProfile(firebaseUser);
        } catch (err) {
          console.warn('User profile ensure skipped during init:', err);
        }
      } else {
        setUser(null);
        setGmailAccessToken(null);
        cloudRawMapRef.current.clear();
        setSyncStatus('local-only');
        setSyncDiagnostics({
          localCount: readStoredLeads(LOCAL_LEADS_KEY).length,
          cloudCount: 0,
          uploadedCount: 0,
          skippedCount: 0,
          lastError: null,
          currentHost: typeof window !== 'undefined' ? window.location.host : '',
        });
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [ensureUserProfile]);

  // Attach real-time Firestore listeners only when authenticated & ready
  useEffect(() => {
    if (!authReady || !user) return;

    let resolvedLeads = false;
    setSyncStatus('connecting');
    const uid = user.uid;

    // Failsafe so the header never remains stuck on "Syncing..." if Firestore stalls or times out
    const syncWatchdog = setTimeout(() => {
      if (!resolvedLeads) {
        setSyncStatus((prev) => {
          if (prev !== 'connecting') return prev;
          return readStoredLeads(LOCAL_LEADS_KEY).length > 0 ? 'live' : 'error';
        });
      }
    }, 12000);

    const profilePath = `users/${uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          profileEnsuredUidRef.current = uid;
          const data = snap.data();
          const rawName = String(data.senderName || '').trim();
          const legacyName =
            rawName === 'Md. Asraf Ali' || rawName === 'Md Asraf Ali, MBA' || rawName === 'Md Asraf Ali'
              ? ''
              : rawName;
          const legacyFirm =
            data.firmName === 'Precision Books, Payroll & US Tax' || data.firmName === 'Asraf Bookkeeping'
              ? ''
              : data.firmName;
          const legacyTitle =
            data.senderTitle === 'Bookkeeper, Payroll & US Tax Specialist' ||
            data.senderTitle === 'QuickBooks Online Advanced Certified ProAdvisor'
              ? ''
              : data.senderTitle;
          const merged: SenderProfile = {
            senderName: legacyName || DEFAULT_SENDER_PROFILE.senderName,
            senderEmail: data.senderEmail || DEFAULT_SENDER_PROFILE.senderEmail,
            firmName: legacyFirm || DEFAULT_SENDER_PROFILE.firmName,
            senderTitle: legacyTitle || DEFAULT_SENDER_PROFILE.senderTitle,
            senderPhone: data.senderPhone || '',
            bookingLink: data.bookingLink || DEFAULT_SENDER_PROFILE.bookingLink,
            portfolioUrl: data.portfolioUrl || DEFAULT_SENDER_PROFILE.portfolioUrl,
            upworkUrl: data.upworkUrl || DEFAULT_SENDER_PROFILE.upworkUrl,
            linkedinProfileUrl: data.linkedinProfileUrl || DEFAULT_SENDER_PROFILE.linkedinProfileUrl,
            defaultServiceFocus: data.defaultServiceFocus || DEFAULT_SENDER_PROFILE.defaultServiceFocus,
          };
          setSenderProfile(merged);
          safeSetLocalStorage(LOCAL_SENDER_PROFILE_KEY, JSON.stringify(merged));
        }
      },
      (error) => {
        console.warn(`Profile snapshot listener warning (${profilePath}):`, error);
      }
    );

    const leadsPath = `users/${uid}/leads`;
    const leadsQuery = query(collection(db, 'users', uid, 'leads'), where('ownerUid', '==', uid));
    const unsubLeads = onSnapshot(
      leadsQuery,
      (snapshot) => {
        resolvedLeads = true;
        const nextCloudRaw = new Map<string, Record<string, any>>();
        const cloudLeads: Lead[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            nextCloudRaw.set(d.id, data);
            return {
              id: d.id,
              placeId: data.placeId,
              companyName: data.companyName,
              ownerName: data.ownerName,
              ownerTitle: data.ownerTitle,
              email: data.email || '',
              phone: data.phone || '',
              website: data.website || '',
              contactUrl: data.contactUrl || '',
              address: data.address || '',
              googleMapsUrl: data.googleMapsUrl || '',
              directoryUrl: data.directoryUrl || '',
              linkedinUrl: data.linkedinUrl || '',
              facebookUrl: data.facebookUrl || '',
              instagramUrl: data.instagramUrl || '',
              city: data.city,
              state: data.state,
              specialty: data.specialty as ConstructionSpecialty,
              serviceFocus: data.serviceFocus || undefined,
              employeeCount: data.employeeCount ?? 5,
              estimatedRevenue: data.estimatedRevenue || '$500k - $1.5M',
              bookkeepingSystem: data.bookkeepingSystem || 'QuickBooks Online',
              rating: data.rating,
              userRatingCount: data.userRatingCount,
              monthlyRetainerValue: data.monthlyRetainerValue,
              isVerified: data.isVerified ?? true,
              verifiedSources: data.verifiedSources || [],
              painPoints: data.painPoints || [],
              notes: data.notes || '',
              status: (data.status as LeadStatus) || LeadStatus.DRAFT,
              saved: true,
              createdAt: formatFirestoreDate(data.createdAt),
              updatedAt: formatFirestoreDate(data.updatedAt),
            };
          })
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        cloudRawMapRef.current = nextCloudRaw;

        const processSnapshotWithIdb = async () => {
          const idbItems = await readLeadsFromIdb(LOCAL_LEADS_KEY).catch(() => [] as Lead[]);
          const byIdPatch = new Map<string, Lead>();
          const byPlacePatch = new Map<string, Lead>();
          const byCompanyPatch = new Map<string, Lead>();
          const registerPatch = (candidate: Lead) => {
            if (!candidate || !candidate.companyName) return;
            const docId = sanitizeDocId(candidate.id, 'lead');
            const hasIntel =
              hasLeadEmail(candidate) ||
              isRealOwnerName(candidate.ownerName) ||
              Boolean(candidate.website?.trim()) ||
              Boolean(candidate.linkedinUrl?.trim() || candidate.facebookUrl?.trim() || candidate.instagramUrl?.trim());
            if (!hasIntel) return;
            const prev = byIdPatch.get(docId);
            const merged = prev ? mergeRicherLeadFields(prev, candidate) : candidate;
            byIdPatch.set(docId, merged);
            if (candidate.placeId) byPlacePatch.set(candidate.placeId, merged);
            const ck = buildCompanyLocationKey(candidate);
            if (ck) byCompanyPatch.set(ck, merged);
          };

          idbItems.forEach((item) => {
            if (item && hasLeadEmail(item)) {
              const docId = sanitizeDocId(item.id, 'lead');
              if (!pendingEmailPatchesRef.current.has(docId)) {
                pendingEmailPatchesRef.current.set(docId, compactEmailLeadRecord(item));
              }
            }
            registerPatch(item);
          });
          leadsRef.current.forEach(registerPatch);
          readStoredLeads(LOCAL_LEADS_SAFETY_BACKUP_KEY).forEach(registerPatch);
          readDiscoveredEmailLeads().forEach(registerPatch);
          pendingEmailPatchesRef.current.forEach(registerPatch);

          const cloudSeenIds = new Set<string>();
          const cloudById = new Map<string, Lead>();
          cloudLeads.forEach((c) => cloudById.set(c.id, c));

          const mergedCloudLeads = cloudLeads.map((cloudLead) => {
            cloudSeenIds.add(cloudLead.id);
            const ck = buildCompanyLocationKey(cloudLead);
            const richer =
              byIdPatch.get(cloudLead.id) ||
              (cloudLead.placeId ? byPlacePatch.get(cloudLead.placeId) : undefined) ||
              (ck ? byCompanyPatch.get(ck) : undefined);

            if (!richer) return cloudLead;

            if (hasLeadEmail(cloudLead) && hasLeadEmail(richer) && cloudLead.email === richer.email) {
              pendingEmailPatchesRef.current.delete(cloudLead.id);
            }

            return mergeRicherLeadFields(cloudLead, richer);
          });

          pendingEmailPatchesRef.current.forEach((pendingItem, pendingId) => {
            if (!cloudSeenIds.has(pendingId) && hasLeadEmail(pendingItem)) {
              mergedCloudLeads.unshift(pendingItem);
              cloudSeenIds.add(pendingId);
            }
          });

          const leadsNeedingCloudPush: Lead[] = [];
          for (const mergedItem of mergedCloudLeads) {
            const cloudCounterpart = cloudById.get(mergedItem.id);
            const missingInCloud = !cloudCounterpart;
            const gainsCloudEmail = Boolean(cloudCounterpart && !hasLeadEmail(cloudCounterpart) && hasLeadEmail(mergedItem));
            const gainsCloudOwner = Boolean(
              cloudCounterpart && !isRealOwnerName(cloudCounterpart.ownerName) && isRealOwnerName(mergedItem.ownerName)
            );
            if (missingInCloud || gainsCloudEmail || gainsCloudOwner) {
              const sig = `${mergedItem.id}|${mergedItem.email || ''}|${mergedItem.ownerName || ''}`;
              if (!autoPushedSignatureRef.current.has(sig)) {
                leadsNeedingCloudPush.push(mergedItem);
              }
            }
          }

          const cloudEmails = cloudLeads.filter(hasLeadEmail).length;
          const localEmails = mergedCloudLeads.filter(hasLeadEmail).length;

          leadsRef.current = mergedCloudLeads;
          setLeads(mergedCloudLeads);
          setSyncDiagnostics((prev) => ({
            ...prev,
            cloudCount: cloudLeads.length,
            localCount: mergedCloudLeads.length,
            cloudEmailCount: cloudEmails,
            localEmailCount: localEmails,
            unsyncedToCloudCount: Math.max(leadsNeedingCloudPush.length, Math.max(0, localEmails - cloudEmails)),
            currentHost: typeof window !== 'undefined' ? window.location.host : prev.currentHost,
          }));
          persistLeadsCache(mergedCloudLeads);
          safeSetLocalStorage(LOCAL_OWNER_UID_KEY, uid);
          setSyncStatus('live');

          // Background diff-only auto-push when local browser holds newer emails/leads than Cloud Firestore
          if (leadsNeedingCloudPush.length > 0 && !autoPushInFlightRef.current && !manualSyncInFlightRef.current) {
            autoPushInFlightRef.current = true;
            try {
              const report = await migrateLocalDataToCloud(uid, mergedCloudLeads, { forceCloudRead: false });
              if (report.lastError) {
                leadsNeedingCloudPush.forEach((l) => {
                  autoPushedSignatureRef.current.add(`${l.id}|${l.email || ''}|${l.ownerName || ''}`);
                });
                setSyncNotice(`Auto-sync paused: ${report.lastError}`);
                setTimeout(() => setSyncNotice(null), 8000);
              } else if (report.uploadedCount > 0) {
                leadsNeedingCloudPush.forEach((l) => {
                  autoPushedSignatureRef.current.add(`${l.id}|${l.email || ''}|${l.ownerName || ''}`);
                });
                setSyncNotice(`Auto-synced ${report.uploadedCount} local lead/email update(s) to Cloud Firestore.`);
                setTimeout(() => setSyncNotice(null), 6000);
              }
            } finally {
              autoPushInFlightRef.current = false;
            }
          }
        };

        void processSnapshotWithIdb();
      },
      (error) => {
        resolvedLeads = true;
        setSyncStatus('error');
        const msg = error instanceof Error ? error.message : String(error);
        if (/quota/i.test(msg)) {
          setSyncNotice('Firestore daily free-tier read quota reached. Using local browser cache until quota resets.');
        } else {
          setSyncNotice('Cloud Firestore connection issue. Showing locally cached leads — click Retry Sync to reconnect.');
        }
        try {
          handleFirestoreError(error, OperationType.LIST, leadsPath);
        } catch {
          // Already logged structured error and updated UI state cleanly
        }
      }
    );

    const templatesPath = `users/${uid}/templates`;
    const templatesQuery = query(collection(db, 'users', uid, 'templates'), where('ownerUid', '==', uid));
    const unsubTemplates = onSnapshot(
      templatesQuery,
      (snapshot) => {
        const cloudTemplates: Template[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: data.name,
              subject: data.subject,
              emailBody: data.emailBody,
              linkedinMessage: data.linkedinMessage || '',
              specialtyFocus: data.specialtyFocus as ConstructionSpecialty | undefined,
              serviceFocus: data.serviceFocus || undefined,
              isDefault: Boolean(data.isDefault),
              description: data.description || '',
              createdAt: formatFirestoreDate(data.createdAt),
              updatedAt: formatFirestoreDate(data.updatedAt),
            };
          })
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        templatesLoadedRef.current = true;
        setCustomTemplates(cloudTemplates);
        safeSetLocalStorage(LOCAL_TEMPLATES_KEY, JSON.stringify(cloudTemplates));
      },
      (error) => {
        console.warn(`Templates snapshot listener warning (${templatesPath}):`, error);
      }
    );

    const activitiesPath = `users/${uid}/activities`;
    const activitiesQuery = query(collection(db, 'users', uid, 'activities'), where('ownerUid', '==', uid));
    const unsubActivities = onSnapshot(
      activitiesQuery,
      (snapshot) => {
        const cloudActivities: OutreachActivity[] = snapshot.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              leadId: data.leadId,
              companyName: data.companyName,
              templateId: data.templateId,
              emailDraft: data.emailDraft || '',
              linkedinDraft: data.linkedinDraft || '',
              createdAt: formatFirestoreDate(data.createdAt),
              updatedAt: formatFirestoreDate(data.updatedAt),
            };
          })
          .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        setActivities(cloudActivities);
        safeSetLocalStorage(LOCAL_ACTIVITIES_KEY, JSON.stringify(cloudActivities));
      },
      (error) => {
        console.warn(`Activities snapshot listener warning (${activitiesPath}):`, error);
      }
    );

    return () => {
      clearTimeout(syncWatchdog);
      unsubProfile();
      unsubLeads();
      unsubTemplates();
      unsubActivities();
    };
  }, [authReady, user]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      // Primary login is strictly for workspace/Firestore sync.
      // Never auto-assign the login email as the Gmail sending account.
    } catch (error: any) {
      const code = error?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // User dismissed or superseded the Google sign-in popup — not a fatal runtime error
        setAuthError(
          'Google sign-in popup was closed before signing in. Tap "Sync Across Devices" to try again.'
        );
        return;
      }
      console.warn('Google Sign-In notice:', code || error?.message || error);
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'Browser blocked the Google sign-in popup. Please allow popups for this site or open in Chrome/Safari to sync across devices.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'This domain is not authorized for Google Sign-In in Firebase Authentication settings.'
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Network error during Google Sign-In. Please check your connection and try again.');
      } else {
        setAuthError('Unable to complete Google sign-in. Please allow popups and try again.');
      }
    }
  };

  const connectGmailAccess = async (hintEmail?: string): Promise<string | null> => {
    setAuthError(null);
    try {
      const targetHint = (hintEmail || senderProfile.senderEmail || '').trim();
      gmailSendProvider.setCustomParameters(
        targetHint
          ? { prompt: 'select_account', login_hint: targetHint }
          : { prompt: 'select_account' }
      );
      const result = await signInWithPopup(gmailSenderAuth, gmailSendProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken || null;
      const email = result.user?.email || null;
      if (token) {
        setGmailAccessToken(token);
        if (email && gmailSenderEmail && email.toLowerCase() !== gmailSenderEmail.toLowerCase()) {
          setGmailReadAccessToken(null);
        }
        setGmailSenderEmail(email);
      }
      return token;
    } catch (error: any) {
      const code = error?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      setAuthError('Could not connect Gmail permission. Please allow popups and try again.');
      return null;
    }
  };

  const disconnectGmailSender = async (): Promise<void> => {
    setGmailAccessToken(null);
    setGmailReadAccessToken(null);
    setGmailSenderEmail(null);
    try {
      await signOut(gmailSenderAuth);
    } catch {
      // ignore secondary sign-out errors
    }
  };

  const sendEmailViaGmail = async (params: {
    to: string;
    subject: string;
    body: string;
    replyTo?: string;
  }): Promise<{ id: string; threadId?: string }> => {
    const token =
      gmailAccessToken || (await connectGmailAccess(senderProfile.senderEmail || undefined));
    if (!token) {
      throw new Error('GMAIL_AUTH_REQUIRED');
    }

    const toAddress = (params.to || '').trim();
    if (!toAddress || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(toAddress)) {
      throw new Error('Please enter a valid recipient email address before sending.');
    }

    const utf8ToBase64 = (str: string): string => {
      const bytes = new TextEncoder().encode(str);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      return btoa(binary);
    };

    const encodeHeaderValue = (val: string): string => {
      const clean = (val || '').replace(/[\r\n]+/g, ' ').trim();
      if (/^[\x20-\x7E]*$/.test(clean)) return clean;
      return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
    };

    const replyToClean = (params.replyTo || '').trim();
    const includeReplyTo =
      Boolean(replyToClean) &&
      (!gmailSenderEmail || replyToClean.toLowerCase() !== gmailSenderEmail.toLowerCase());

    const rawLines = [
      `To: ${toAddress}`,
      includeReplyTo ? `Reply-To: ${replyToClean}` : null,
      `Subject: ${encodeHeaderValue(params.subject || 'QuickBooks question')}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
      '',
      utf8ToBase64((params.body || '').replace(/\r?\n/g, '\r\n')),
    ].filter((line): line is string => line !== null);

    const mimeMessage = rawLines.join('\r\n');
    const rawEncoded = utf8ToBase64(mimeMessage)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: rawEncoded }),
    });

    if (res.status === 401 || res.status === 403) {
      setGmailAccessToken(null);
      throw new Error('GMAIL_AUTH_REQUIRED');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Gmail send failed (${res.status})`);
    }
    return { id: String(data.id || ''), threadId: data.threadId ? String(data.threadId) : undefined };
  };

  const connectGmailReadAccess = async (hintEmail?: string): Promise<string | null> => {
    setAuthError(null);
    try {
      const targetHint = (hintEmail || gmailSenderEmail || senderProfile.senderEmail || '').trim();
      gmailReadProvider.setCustomParameters(
        targetHint
          ? { prompt: 'select_account', login_hint: targetHint }
          : { prompt: 'select_account' }
      );
      const result = await signInWithPopup(gmailSenderAuth, gmailReadProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken || null;
      const email = result.user?.email || null;
      if (token) {
        setGmailAccessToken(token);
        setGmailReadAccessToken(token);
        setGmailSenderEmail(email);
      }
      return token;
    } catch (error: any) {
      const code = error?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      setAuthError('Could not connect Gmail read permission. Please allow popups and try again.');
      return null;
    }
  };

  const checkGmailDeliveryReport = async (targetEmails: string[]): Promise<GmailDeliveryReport> => {
    const token = gmailReadAccessToken || (await connectGmailReadAccess());
    if (!token) {
      throw new Error('GMAIL_READ_AUTH_REQUIRED');
    }

    const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
    const normalizedTargets = Array.from(
      new Set(
        targetEmails
          .map((e) => String(e || '').trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e))
      )
    );
    const targetSet = new Set(normalizedTargets);

    if (targetSet.size === 0) {
      return {
        sentEmails: [],
        bouncedEmails: [],
        repliedEmails: [],
        bounceDetails: {},
        replyDetails: {},
        checkedAt: new Date().toISOString(),
      };
    }

    const gmailGet = async (path: string) => {
      const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        setGmailReadAccessToken(null);
        throw new Error('GMAIL_READ_AUTH_REQUIRED');
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error?.message || `Gmail check failed (${res.status})`);
      }
      return res.json();
    };

    const fetchIds = async (q: string, maxResults: number): Promise<string[]> => {
      const params = new URLSearchParams({ q, maxResults: String(maxResults) });
      const data = await gmailGet(`messages?${params.toString()}`);
      return Array.isArray(data?.messages) ? data.messages.map((m: any) => String(m.id)) : [];
    };

    const fetchMessagesBatch = async (ids: string[], headers: string[]) => {
      const out: any[] = [];
      const hdrQuery = headers.map((h) => `metadataHeaders=${encodeURIComponent(h)}`).join('&');
      for (let i = 0; i < ids.length; i += 10) {
        const chunk = ids.slice(i, i + 10);
        const items = await Promise.all(
          chunk.map((id) =>
            gmailGet(`messages/${encodeURIComponent(id)}?format=metadata&${hdrQuery}`).catch(() => null)
          )
        );
        items.forEach((item) => {
          if (item) out.push(item);
        });
      }
      return out;
    };

    const headerMap = (msg: any): Record<string, string> => {
      const map: Record<string, string> = {};
      const hdrs = msg?.payload?.headers;
      if (Array.isArray(hdrs)) {
        hdrs.forEach((h: any) => {
          if (h?.name) map[String(h.name).toLowerCase()] = String(h.value || '');
        });
      }
      return map;
    };

    const [bounceIds, inboxIds, sentIds] = await Promise.all([
      fetchIds('from:(mailer-daemon OR postmaster) newer_than:60d', 60),
      fetchIds('in:inbox -from:me -from:(mailer-daemon OR postmaster) newer_than:60d', 80),
      fetchIds('in:sent newer_than:60d', 100),
    ]);

    const [bounceMsgs, inboxMsgs, sentMsgs] = await Promise.all([
      fetchMessagesBatch(bounceIds, ['Subject', 'X-Failed-Recipients', 'Failed-Recipients', 'Date']),
      fetchMessagesBatch(inboxIds, ['From', 'Subject', 'Date']),
      fetchMessagesBatch(sentIds, ['To', 'Subject', 'Date']),
    ]);

    const sentSet = new Set<string>();
    const bouncedSet = new Set<string>();
    const repliedSet = new Set<string>();
    const bounceDetails: Record<string, string> = {};
    const replyDetails: Record<string, string> = {};

    for (const msg of sentMsgs) {
      const h = headerMap(msg);
      const toVal = h['to'] || '';
      const matches = toVal.match(emailRegex) || [];
      for (const m of matches) {
        const em = m.toLowerCase();
        if (targetSet.has(em)) sentSet.add(em);
      }
    }

    for (const msg of inboxMsgs) {
      const h = headerMap(msg);
      const fromVal = h['from'] || '';
      const matches = fromVal.match(emailRegex) || [];
      const snippet = String(msg?.snippet || '').trim();
      for (const m of matches) {
        const em = m.toLowerCase();
        if (targetSet.has(em)) {
          repliedSet.add(em);
          if (!replyDetails[em]) {
            replyDetails[em] = snippet || h['subject'] || 'Reply received in inbox';
          }
        }
      }
    }

    for (const msg of bounceMsgs) {
      const h = headerMap(msg);
      const snippet = String(msg?.snippet || '').trim();
      const combined = `${h['x-failed-recipients'] || ''} ${h['failed-recipients'] || ''} ${h['subject'] || ''} ${snippet}`;
      const matches = combined.match(emailRegex) || [];
      for (const m of matches) {
        const em = m.toLowerCase();
        if (targetSet.has(em)) {
          bouncedSet.add(em);
          if (!bounceDetails[em]) {
            bounceDetails[em] = snippet || h['subject'] || 'Delivery failed (bounced)';
          }
        }
      }
    }

    return {
      sentEmails: Array.from(sentSet),
      bouncedEmails: Array.from(bouncedSet),
      repliedEmails: Array.from(repliedSet),
      bounceDetails,
      replyDetails,
      checkedAt: new Date().toISOString(),
    };
  };

  const signOutUser = async () => {
    try {
      setGmailAccessToken(null);
      setGmailReadAccessToken(null);
      setGmailSenderEmail(null);
      await signOut(gmailSenderAuth).catch(() => {});
      await signOut(auth);
      profileEnsuredUidRef.current = null;
      templatesLoadedRef.current = false;
      manualSyncInFlightRef.current = false;
      syncCancelRequestedRef.current = false;
      cloudRawMapRef.current.clear();
      setSyncProgress(null);
      leadsRef.current = [];
      setLeads([]);
      setCustomTemplates([]);
      setActivities([]);
      localStorage.removeItem(LOCAL_LEADS_KEY);
      localStorage.removeItem(LOCAL_LEADS_SAFETY_BACKUP_KEY);
      localStorage.removeItem(LOCAL_DISCOVERED_EMAILS_KEY);
      localStorage.removeItem(LOCAL_TEMPLATES_KEY);
      localStorage.removeItem(LOCAL_ACTIVITIES_KEY);
      safeSetLocalStorage(LOCAL_OWNER_UID_KEY, 'guest');
      setSyncStatus('local-only');
    } catch (error) {
      console.error('Sign out error:', error);
    }
  };

  const cancelCloudSync = useCallback(() => {
    syncCancelRequestedRef.current = true;
    setSyncProgress((prev) => (prev ? { ...prev, label: 'Stopping...' } : null));
  }, []);

  const syncLocalToCloudNow = async (): Promise<SyncDiagnostics> => {
    const liveLeads = leadsRef.current;
    const emptyDiag: SyncDiagnostics = {
      localCount: liveLeads.length,
      cloudCount: syncDiagnostics.cloudCount || 0,
      localEmailCount: syncDiagnostics.localEmailCount,
      cloudEmailCount: syncDiagnostics.cloudEmailCount,
      unsyncedToCloudCount: syncDiagnostics.unsyncedToCloudCount,
      uploadedCount: 0,
      skippedCount: 0,
      lastError: user ? null : 'Not signed in',
      currentHost: typeof window !== 'undefined' ? window.location.host : '',
    };
    if (!user) return emptyDiag;
    if (manualSyncInFlightRef.current) {
      return {
        ...emptyDiag,
        lastError: 'A Cloud sync is already in progress. Tap Stop if you want to cancel it.',
      };
    }

    manualSyncInFlightRef.current = true;
    syncCancelRequestedRef.current = false;
    setSyncStatus('connecting');
    setSyncProgress({ active: true, done: 0, total: 0, label: 'Connecting to Cloud...' });

    try {
      await ensureUserProfile(user);
      const report = await migrateLocalDataToCloud(user.uid, liveLeads, { forceCloudRead: false });
      setSyncStatus(report.lastError ? 'error' : 'live');
      if (report.uploadedCount > 0 && !report.lastError) {
        setSyncNotice(
          `Uploaded ${report.uploadedCount} lead(s). Cloud now holds ${report.cloudCount} lead(s) (${report.cloudEmailCount ?? ''} emails) for ${user.email || 'this account'}.`
        );
      } else if (report.lastError || report.skippedCount > 0) {
        setSyncNotice(
          report.lastError
            ? `Sync paused (${report.uploadedCount} uploaded, ${report.skippedCount} pending): ${report.lastError}`
            : `Skipped ${report.skippedCount} lead(s) during sync. Cloud has ${report.cloudCount} lead(s).`
        );
      } else {
        setSyncNotice(
          `Cloud is up to date (${report.cloudCount} leads, ${report.cloudEmailCount ?? 0} with email) for ${user.email || 'this account'}.`
        );
      }
      setTimeout(() => setSyncNotice(null), 8000);
      return report;
    } catch (err: unknown) {
      setSyncStatus('error');
      const errMsg = isFirestoreQuotaError(err)
        ? 'Firestore daily free-tier quota exceeded (resets midnight Pacific). Use Backup (.json) if moving devices today.'
        : isFirestoreTimeoutOrUnavailableError(err)
          ? 'Cloud sync timed out (Firestore connection stalled or throttled). Your leads remain safe in this browser — try again shortly or use Backup (.json).'
          : err instanceof Error
            ? err.message
            : String(err);
      const errDiag: SyncDiagnostics = {
        ...emptyDiag,
        lastError: errMsg,
      };
      setSyncDiagnostics(errDiag);
      setSyncNotice(`Sync issue: ${errMsg}`);
      setTimeout(() => setSyncNotice(null), 8000);
      return errDiag;
    } finally {
      manualSyncInFlightRef.current = false;
      syncCancelRequestedRef.current = false;
      setSyncProgress(null);
      setSyncStatus((prev) => (prev === 'connecting' ? 'live' : prev));
    }
  };

  const updateSenderProfile = async (updates: Partial<SenderProfile>) => {
    const merged: SenderProfile = {
      senderName: clampStr(updates.senderName ?? senderProfile.senderName, 120),
      senderEmail: clampStr(updates.senderEmail ?? senderProfile.senderEmail, 160),
      firmName: clampStr(updates.firmName ?? senderProfile.firmName, 160, DEFAULT_SENDER_PROFILE.firmName),
      senderTitle: clampStr(updates.senderTitle ?? senderProfile.senderTitle, 100, DEFAULT_SENDER_PROFILE.senderTitle),
      senderPhone: clampStr(updates.senderPhone ?? senderProfile.senderPhone, 40),
      bookingLink: clampStr(updates.bookingLink ?? senderProfile.bookingLink, 400),
      portfolioUrl: clampStr(updates.portfolioUrl ?? senderProfile.portfolioUrl, 400),
      upworkUrl: clampStr(updates.upworkUrl ?? senderProfile.upworkUrl, 400),
      linkedinProfileUrl: clampStr(updates.linkedinProfileUrl ?? senderProfile.linkedinProfileUrl, 400),
      defaultServiceFocus: clampStr(
        updates.defaultServiceFocus ?? senderProfile.defaultServiceFocus,
        100,
        DEFAULT_SENDER_PROFILE.defaultServiceFocus
      ),
    };

    setSenderProfile(merged);
    safeSetLocalStorage(LOCAL_SENDER_PROFILE_KEY, JSON.stringify(merged));

    if (!user) return;

    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        senderName: merged.senderName,
        senderEmail: merged.senderEmail,
        firmName: merged.firmName,
        senderTitle: merged.senderTitle,
        senderPhone: merged.senderPhone,
        bookingLink: merged.bookingLink,
        portfolioUrl: merged.portfolioUrl || '',
        upworkUrl: merged.upworkUrl || '',
        linkedinProfileUrl: merged.linkedinProfileUrl || '',
        defaultServiceFocus: merged.defaultServiceFocus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const saveLead = async (lead: Lead) => {
    const docId = sanitizeDocId(lead.id, 'lead');
    const normalizedLead: Lead = { ...lead, id: docId, saved: true };

    if (!user) {
      setLeads((prev) => {
        const exists = prev.some((l) => l.id === docId);
        const next = exists ? prev.filter((l) => l.id !== docId) : [normalizedLead, ...prev];
        leadsRef.current = next;
        persistLeadsCache(next);
        return next;
      });
      return;
    }

    const exists = leadsRef.current.some((l) => l.id === docId);
    const path = `users/${user.uid}/leads/${docId}`;
    const ref = doc(db, 'users', user.uid, 'leads', docId);
    try {
      if (exists) {
        setLeads((prev) => {
          const next = prev.filter((l) => l.id !== docId);
          leadsRef.current = next;
          persistLeadsCache(next);
          return next;
        });
        await deleteDoc(ref);
      } else {
        await ensureUserProfile(user);
        setLeads((prev) => {
          const next = [normalizedLead, ...prev.filter((l) => l.id !== docId)];
          leadsRef.current = next;
          persistLeadsCache(next);
          return next;
        });
        await setDoc(ref, buildLeadCreatePayload(normalizedLead, user.uid, docId));
      }
    } catch (error) {
      handleFirestoreError(error, exists ? OperationType.DELETE : OperationType.CREATE, path);
    }
  };

  const saveLeadsBatch = async (leadsToSave: Lead[]): Promise<number> => {
    if (!leadsToSave || leadsToSave.length === 0) return 0;

    const currentLeads = leadsRef.current;
    const existingById = new Map<string, Lead>();
    const existingByPlaceId = new Map<string, Lead>();
    const existingByCompanyKey = new Map<string, Lead>();
    currentLeads.forEach((l) => {
      existingById.set(l.id, l);
      if (l.placeId) existingByPlaceId.set(l.placeId, l);
      const ck = buildCompanyLocationKey(l);
      if (ck && !existingByCompanyKey.has(ck)) existingByCompanyKey.set(ck, l);
    });

    const uniqueNewLeads: Lead[] = [];
    const leadsToUpgradeMap = new Map<string, Lead>();
    const seen = new Set<string>();
    const seenNewKeys = new Set<string>();

    for (const raw of leadsToSave) {
      const docId = sanitizeDocId(raw.id, 'lead');
      const ck = buildCompanyLocationKey(raw);
      if (seen.has(docId) || (ck && seenNewKeys.has(ck))) continue;
      seen.add(docId);

      const existingMatch =
        existingById.get(docId) ||
        (raw.placeId ? existingByPlaceId.get(raw.placeId) : undefined) ||
        (ck ? existingByCompanyKey.get(ck) : undefined);

      if (!existingMatch) {
        if (ck) seenNewKeys.add(ck);
        const nowIso = new Date().toISOString();
        const readyLead: Lead = {
          ...raw,
          id: docId,
          saved: true,
          status: raw.status || LeadStatus.DRAFT,
          createdAt: raw.createdAt || nowIso,
          updatedAt: nowIso,
        };
        uniqueNewLeads.push(readyLead);
        existingById.set(docId, readyLead);
        if (readyLead.placeId) existingByPlaceId.set(readyLead.placeId, readyLead);
        if (ck) existingByCompanyKey.set(ck, readyLead);
      } else {
        const prevTarget = leadsToUpgradeMap.get(existingMatch.id) || existingMatch;
        const gainsEmail = !hasLeadEmail(prevTarget) && hasLeadEmail(raw);
        const gainsOwner = !isRealOwnerName(prevTarget.ownerName) && isRealOwnerName(raw.ownerName);
        const gainsPhone = !prevTarget.phone?.trim() && Boolean(raw.phone?.trim());
        const gainsWebsite = !prevTarget.website?.trim() && Boolean(raw.website?.trim());
        const gainsSocial =
          (!prevTarget.linkedinUrl?.trim() && Boolean(raw.linkedinUrl?.trim())) ||
          (!prevTarget.facebookUrl?.trim() && Boolean(raw.facebookUrl?.trim())) ||
          (!prevTarget.instagramUrl?.trim() && Boolean(raw.instagramUrl?.trim())) ||
          (!prevTarget.contactUrl?.trim() && Boolean(raw.contactUrl?.trim())) ||
          (!prevTarget.directoryUrl?.trim() && Boolean(raw.directoryUrl?.trim()));

        if (gainsEmail || gainsOwner || gainsPhone || gainsWebsite || gainsSocial) {
          const mergedUpgrade: Lead = {
            ...prevTarget,
            ownerName: isRealOwnerName(raw.ownerName) ? raw.ownerName : prevTarget.ownerName,
            ownerTitle: isRealOwnerName(raw.ownerName)
              ? raw.ownerTitle || prevTarget.ownerTitle
              : prevTarget.ownerTitle,
            email: hasLeadEmail(raw) ? raw.email : prevTarget.email,
            phone: raw.phone?.trim() ? raw.phone : prevTarget.phone,
            website: raw.website?.trim() ? raw.website : prevTarget.website,
            directoryUrl: raw.directoryUrl?.trim() ? raw.directoryUrl : prevTarget.directoryUrl,
            linkedinUrl: raw.linkedinUrl?.trim() ? raw.linkedinUrl : prevTarget.linkedinUrl,
            facebookUrl: raw.facebookUrl?.trim() ? raw.facebookUrl : prevTarget.facebookUrl,
            instagramUrl: raw.instagramUrl?.trim() ? raw.instagramUrl : prevTarget.instagramUrl,
            contactUrl: raw.contactUrl?.trim() ? raw.contactUrl : prevTarget.contactUrl,
            bookkeepingSystem: raw.bookkeepingSystem || prevTarget.bookkeepingSystem,
            verifiedSources:
              raw.verifiedSources && raw.verifiedSources.length > 0
                ? Array.from(new Set([...(prevTarget.verifiedSources || []), ...raw.verifiedSources])).slice(0, 8)
                : prevTarget.verifiedSources,
            painPoints:
              raw.painPoints && raw.painPoints.length > 0 ? raw.painPoints : prevTarget.painPoints,
            saved: true,
            updatedAt: new Date().toISOString(),
          };
          leadsToUpgradeMap.set(existingMatch.id, mergedUpgrade);
        }
      }
    }

    const leadsToUpgrade = Array.from(leadsToUpgradeMap.values());
    if (uniqueNewLeads.length === 0 && leadsToUpgrade.length === 0) return 0;

    // Record any email-bearing leads immediately into pendingEmailPatchesRef & compact bridge
    [...uniqueNewLeads, ...leadsToUpgrade].forEach((l) => {
      if (hasLeadEmail(l) || isRealOwnerName(l.ownerName)) {
        const compact = compactEmailLeadRecord(l);
        pendingEmailPatchesRef.current.set(compact.id, compact);
      }
    });
    persistDiscoveredEmailLeads([...uniqueNewLeads, ...leadsToUpgrade].filter(hasLeadEmail));

    // Immediately update local React state & lossless cache (even while Cloud sync runs)
    // so Pipeline's "Email Found Only" count & list update instantaneously without waiting on onSnapshot
    const nextLeadsSnapshot = (() => {
      const upgradedPrev = currentLeads.map((l) => leadsToUpgradeMap.get(l.id) || l);
      const existingIdsInPrev = new Set(upgradedPrev.map((l) => l.id));
      const genuinelyNew = uniqueNewLeads.filter((l) => !existingIdsInPrev.has(l.id));
      return [...genuinelyNew, ...upgradedPrev];
    })();
    leadsRef.current = nextLeadsSnapshot;
    setLeads(nextLeadsSnapshot);
    persistLeadsCache(nextLeadsSnapshot);

    if (!user) {
      return uniqueNewLeads.length + leadsToUpgrade.length;
    }

    const CHUNK_SIZE = 200;
    const basePath = `users/${user.uid}/leads`;
    let savedCount = 0;
    const failedToBackup: Lead[] = [];

    try {
      await ensureUserProfile(user);
    } catch {
      // Continue; per-doc fallback will also attempt ensureUserProfile(user, true)
    }

    try {
      for (let i = 0; i < uniqueNewLeads.length; i += CHUNK_SIZE) {
        const chunk = uniqueNewLeads.slice(i, i + CHUNK_SIZE);
        try {
          const batch = writeBatch(db);
          for (const item of chunk) {
            const ref = doc(db, 'users', user.uid, 'leads', item.id);
            batch.set(ref, buildLeadCreatePayload(item, user.uid, item.id));
          }
          await batch.commit();
          savedCount += chunk.length;
        } catch {
          try {
            await ensureUserProfile(user, true);
          } catch {
            // proceed with per-doc fallback
          }
          for (const item of chunk) {
            try {
              await setDoc(
                doc(db, 'users', user.uid, 'leads', item.id),
                buildLeadCreatePayload(item, user.uid, item.id)
              );
              savedCount += 1;
            } catch (itemErr) {
              failedToBackup.push(item);
              console.warn('Queued lead in local backup after Cloud write failure:', item.id, itemErr);
            }
          }
        }
      }

      if (leadsToUpgrade.length > 0) {
        const upgradeRes = await batchUpdateLeadDetails(leadsToUpgrade);
        savedCount += upgradeRes.savedIds.length;
      }

      if (failedToBackup.length > 0) {
        const existingSafety = readStoredLeads(LOCAL_LEADS_SAFETY_BACKUP_KEY);
        const mergedSafety = new Map<string, Lead>();
        existingSafety.forEach((l) => l?.id && mergedSafety.set(l.id, l));
        failedToBackup.forEach((l) => mergedSafety.set(l.id, l));
        safeSetLocalStorage(LOCAL_LEADS_SAFETY_BACKUP_KEY, JSON.stringify(Array.from(mergedSafety.values())));
      }

      return Math.max(savedCount, uniqueNewLeads.length + leadsToUpgrade.length);
    } catch (error) {
      if (uniqueNewLeads.length > 0) {
        const existingSafety = readStoredLeads(LOCAL_LEADS_SAFETY_BACKUP_KEY);
        const mergedSafety = new Map<string, Lead>();
        existingSafety.forEach((l) => l?.id && mergedSafety.set(l.id, l));
        uniqueNewLeads.forEach((l) => mergedSafety.set(l.id, l));
        safeSetLocalStorage(LOCAL_LEADS_SAFETY_BACKUP_KEY, JSON.stringify(Array.from(mergedSafety.values())));
      }
      handleFirestoreError(error, OperationType.WRITE, basePath);
      return uniqueNewLeads.length + leadsToUpgrade.length;
    }
  };

  const importLeadsBackup = async (importedLeads: Lead[]): Promise<number> => {
    if (!Array.isArray(importedLeads) || importedLeads.length === 0) return 0;
    const cleaned = importedLeads
      .filter((item) => item && typeof item === 'object' && typeof item.companyName === 'string' && item.companyName.trim().length > 0)
      .map((item, idx) => ({
        ...item,
        id: sanitizeDocId(String(item.id || `import_${idx}_${Date.now()}`), 'lead'),
        saved: true,
      }));
    return saveLeadsBatch(cleaned);
  };

  const removeLead = async (id: string) => {
    const docId = sanitizeDocId(id, 'lead');
    if (!user) {
      setLeads((prev) => {
        const next = prev.filter((l) => l.id !== docId && l.id !== id);
        leadsRef.current = next;
        persistLeadsCache(next);
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/leads/${docId}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'leads', docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const bulkRemoveLeads = async (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const docIds = Array.from(new Set(ids.map((id) => sanitizeDocId(id, 'lead'))));

    if (!user) {
      const idSet = new Set([...ids, ...docIds]);
      setLeads((prev) => {
        const next = prev.filter((l) => !idSet.has(l.id));
        leadsRef.current = next;
        persistLeadsCache(next);
        return next;
      });
      return;
    }

    const CHUNK_SIZE = 400;
    const basePath = `users/${user.uid}/leads`;
    try {
      for (let i = 0; i < docIds.length; i += CHUNK_SIZE) {
        const chunk = docIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const docId of chunk) {
          batch.delete(doc(db, 'users', user.uid, 'leads', docId));
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, basePath);
    }
  };

  const repairAndSaveLeadUpdate = useCallback(
    async (docId: string, partialUpdates: Partial<Lead>, operationPath: string) => {
      if (!user) return;
      const leadRef = doc(db, 'users', user.uid, 'leads', docId);
      try {
        await ensureUserProfile(user);
        const existingSnap = await getDoc(leadRef);
        if (existingSnap.exists()) {
          const repaired = buildLeadRepairPayload(existingSnap.data(), partialUpdates, user.uid, docId);
          await setDoc(leadRef, repaired);
          return;
        }
        const matchedLocal = leads.find((l) => l.id === docId || sanitizeDocId(l.id, 'lead') === docId);
        if (matchedLocal || partialUpdates.companyName) {
          const fallbackLead: Lead = {
            ...(matchedLocal || ({} as Lead)),
            ...partialUpdates,
            id: docId,
            saved: true,
          };
          await setDoc(leadRef, buildLeadCreatePayload(fallbackLead, user.uid, docId));
        }
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.UPDATE, operationPath);
      }
    },
    [ensureUserProfile, leads, user]
  );

  const updateLeadStatus = async (id: string, status: LeadStatus) => {
    const docId = sanitizeDocId(id, 'lead');
    if (!user) {
      setLeads((prev) => {
        const next = prev.map((l) => (l.id === id || l.id === docId ? { ...l, status, updatedAt: new Date().toISOString() } : l));
        leadsRef.current = next;
        persistLeadsCache(next);
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/leads/${docId}`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'leads', docId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch {
      await repairAndSaveLeadUpdate(docId, { status }, path);
    }
  };

  const bulkUpdateLeadStatus = async (ids: string[], status: LeadStatus) => {
    if (!ids || ids.length === 0) return;
    const docIds = Array.from(new Set(ids.map((id) => sanitizeDocId(id, 'lead'))));

    if (!user) {
      const idSet = new Set([...ids, ...docIds]);
      const nowIso = new Date().toISOString();
      setLeads((prev) => {
        const next = prev.map((l) => (idSet.has(l.id) ? { ...l, status, updatedAt: nowIso } : l));
        leadsRef.current = next;
        persistLeadsCache(next);
        return next;
      });
      return;
    }

    const CHUNK_SIZE = 400;
    try {
      for (let i = 0; i < docIds.length; i += CHUNK_SIZE) {
        const chunk = docIds.slice(i, i + CHUNK_SIZE);
        try {
          const batch = writeBatch(db);
          for (const docId of chunk) {
            batch.update(doc(db, 'users', user.uid, 'leads', docId), {
              status,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch {
          for (const docId of chunk) {
            await updateLeadStatus(docId, status);
          }
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/leads`);
    }
  };

  const updateLeadNotes = async (id: string, notes: string) => {
    const docId = sanitizeDocId(id, 'lead');
    const safeNotes = clampStr(notes, 4000, '');
    if (!user) {
      setLeads((prev) => {
        const next = prev.map((l) => (l.id === id || l.id === docId ? { ...l, notes: safeNotes, updatedAt: new Date().toISOString() } : l));
        leadsRef.current = next;
        persistLeadsCache(next);
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/leads/${docId}`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'leads', docId), {
        notes: safeNotes,
        updatedAt: serverTimestamp(),
      });
    } catch {
      await repairAndSaveLeadUpdate(docId, { notes: safeNotes }, path);
    }
  };

  const updateLeadRetainer = async (id: string, monthlyRetainerValue: number) => {
    const docId = sanitizeDocId(id, 'lead');
    const safeValue = Math.max(0, Math.min(100000, Math.round(Number(monthlyRetainerValue) || 0)));
    if (!user) {
      setLeads((prev) => {
        const next = prev.map((l) => (l.id === id || l.id === docId ? { ...l, monthlyRetainerValue: safeValue, updatedAt: new Date().toISOString() } : l));
        leadsRef.current = next;
        persistLeadsCache(next);
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/leads/${docId}`;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'leads', docId), {
        monthlyRetainerValue: safeValue,
        updatedAt: serverTimestamp(),
      });
    } catch {
      await repairAndSaveLeadUpdate(docId, { monthlyRetainerValue: safeValue }, path);
    }
  };

  const updateLeadDetails = async (lead: Lead) => {
    const requestedDocId = sanitizeDocId(lead.id, 'lead');
    const ck = buildCompanyLocationKey(lead);
    const matchedSaved = leadsRef.current.find(
      (l) =>
        l.id === requestedDocId ||
        l.id === lead.id ||
        (Boolean(lead.placeId) && l.placeId === lead.placeId) ||
        (Boolean(ck) && buildCompanyLocationKey(l) === ck)
    );
    const docId = matchedSaved ? sanitizeDocId(matchedSaved.id, 'lead') : requestedDocId;
    const nowIso = new Date().toISOString();
    const enrichedLead: Lead = { ...lead, id: docId, saved: true, updatedAt: nowIso };

    if (hasLeadEmail(enrichedLead) || isRealOwnerName(enrichedLead.ownerName)) {
      pendingEmailPatchesRef.current.set(docId, compactEmailLeadRecord(enrichedLead));
    }
    if (hasLeadEmail(enrichedLead)) {
      persistDiscoveredEmailLeads([enrichedLead]);
    }

    setLeads((prev) => {
      const exists = prev.some(
        (l) =>
          l.id === lead.id ||
          l.id === docId ||
          (Boolean(lead.placeId) && l.placeId === lead.placeId) ||
          (Boolean(ck) && buildCompanyLocationKey(l) === ck)
      );
      const next = exists
        ? prev.map((l) =>
            l.id === lead.id ||
            l.id === docId ||
            (Boolean(lead.placeId) && l.placeId === lead.placeId) ||
            (Boolean(ck) && buildCompanyLocationKey(l) === ck)
              ? { ...l, ...lead, id: l.id, saved: true, updatedAt: nowIso }
              : l
          )
        : [enrichedLead, ...prev];
      leadsRef.current = next;
      persistLeadsCache(next);
      return next;
    });

    if (!user) {
      return;
    }

    const path = `users/${user.uid}/leads/${docId}`;
    const leadRef = doc(db, 'users', user.uid, 'leads', docId);
    const filteredPainPoints = (Array.isArray(lead.painPoints) ? lead.painPoints : [])
      .slice(0, 5)
      .map((p) => clampStr(p, 500).trim())
      .filter(Boolean);
    const safePainPoints =
      filteredPainPoints.length > 0
        ? filteredPainPoints
        : ['Monthly QuickBooks Online bookkeeping, catch-up cleanup & reconciliations'];

    const safeSources = (Array.isArray(lead.verifiedSources) ? lead.verifiedSources : [])
      .slice(0, 8)
      .map((s) => clampStr(s, 100).trim())
      .filter(Boolean);

    const updatePayload: Record<string, unknown> = {
      ownerName: nonEmptyClamp(lead.ownerName, 120, 'Owner / Principal'),
      ownerTitle: nonEmptyClamp(lead.ownerTitle, 80, 'Owner'),
      email: clampStr(lead.email, 160, ''),
      phone: clampStr(lead.phone, 40, ''),
      website: clampStr(lead.website, 400, ''),
      contactUrl: clampStr(lead.contactUrl, 400, ''),
      address: clampStr(lead.address, 300, ''),
      googleMapsUrl: clampStr(lead.googleMapsUrl, 500, ''),
      directoryUrl: clampStr(lead.directoryUrl, 500, ''),
      linkedinUrl: clampStr(lead.linkedinUrl, 400, ''),
      facebookUrl: clampStr(lead.facebookUrl, 400, ''),
      instagramUrl: clampStr(lead.instagramUrl, 400, ''),
      bookkeepingSystem: nonEmptyClamp(lead.bookkeepingSystem, 80, 'QuickBooks Online'),
      estimatedRevenue: nonEmptyClamp(lead.estimatedRevenue, 80, '$500k - $1.5M'),
      employeeCount: Math.max(0, Math.min(100000, Math.round(Number(lead.employeeCount) || 0))),
      painPoints: safePainPoints,
      verifiedSources: safeSources,
      isVerified: Boolean(lead.isVerified ?? true),
      updatedAt: serverTimestamp(),
    };
    if (lead.serviceFocus) {
      updatePayload.serviceFocus = clampStr(lead.serviceFocus, 100);
    }

    try {
      const existingSnap = await getDoc(leadRef);
      if (!existingSnap.exists()) {
        if (matchedSaved || lead.saved) {
          await ensureUserProfile(user);
          await setDoc(leadRef, buildLeadCreatePayload({ ...lead, id: docId }, user.uid, docId));
        }
        pendingEmailPatchesRef.current.delete(docId);
        removeDiscoveredEmailIds([docId]);
        return;
      }
      try {
        await updateDoc(leadRef, updatePayload);
      } catch {
        await ensureUserProfile(user, true);
        const repaired = buildLeadRepairPayload(existingSnap.data(), { ...lead, painPoints: safePainPoints, verifiedSources: safeSources }, user.uid, docId);
        await setDoc(leadRef, repaired);
      }
      pendingEmailPatchesRef.current.delete(docId);
      removeDiscoveredEmailIds([docId]);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const batchUpdateLeadDetails = async (updatedLeads: Lead[]): Promise<BatchUpdateResult> => {
    if (!updatedLeads || updatedLeads.length === 0) {
      return { savedIds: [], failedIds: [], lastError: null };
    }

    const currentSnapshot = leadsRef.current;
    const resolveDocId = (lead: Lead) => {
      const requestedDocId = sanitizeDocId(lead.id, 'lead');
      const ck = buildCompanyLocationKey(lead);
      const matchedSaved = currentSnapshot.find(
        (l) =>
          l.id === requestedDocId ||
          l.id === lead.id ||
          (Boolean(lead.placeId) && l.placeId === lead.placeId) ||
          (Boolean(ck) && buildCompanyLocationKey(l) === ck)
      );
      return matchedSaved ? sanitizeDocId(matchedSaved.id, 'lead') : requestedDocId;
    };

    const resolvedEntries = updatedLeads.map((lead) => ({
      lead,
      docId: resolveDocId(lead),
    }));

    const buildSafeUpdatePayload = (lead: Lead): Record<string, unknown> => {
      const filteredPainPoints = (Array.isArray(lead.painPoints) ? lead.painPoints : [])
        .slice(0, 5)
        .map((p) => clampStr(p, 500).trim())
        .filter(Boolean);
      const safePainPoints =
        filteredPainPoints.length > 0
          ? filteredPainPoints
          : ['Monthly QuickBooks Online bookkeeping, catch-up cleanup & reconciliations'];

      const safeSources = (Array.isArray(lead.verifiedSources) ? lead.verifiedSources : [])
        .slice(0, 8)
        .map((s) => clampStr(s, 100).trim())
        .filter(Boolean);

      const updatePayload: Record<string, unknown> = {
        ownerName: nonEmptyClamp(lead.ownerName, 120, 'Owner / Principal'),
        ownerTitle: nonEmptyClamp(lead.ownerTitle, 80, 'Owner'),
        email: clampStr(lead.email, 160, ''),
        phone: clampStr(lead.phone, 40, ''),
        website: clampStr(lead.website, 400, ''),
        contactUrl: clampStr(lead.contactUrl, 400, ''),
        address: clampStr(lead.address, 300, ''),
        googleMapsUrl: clampStr(lead.googleMapsUrl, 500, ''),
        directoryUrl: clampStr(lead.directoryUrl, 500, ''),
        linkedinUrl: clampStr(lead.linkedinUrl, 400, ''),
        facebookUrl: clampStr(lead.facebookUrl, 400, ''),
        instagramUrl: clampStr(lead.instagramUrl, 400, ''),
        bookkeepingSystem: nonEmptyClamp(lead.bookkeepingSystem, 80, 'QuickBooks Online'),
        estimatedRevenue: nonEmptyClamp(lead.estimatedRevenue, 80, '$500k - $1.5M'),
        employeeCount: Math.max(0, Math.min(100000, Math.round(Number(lead.employeeCount) || 0))),
        painPoints: safePainPoints,
        verifiedSources: safeSources,
        isVerified: Boolean(lead.isVerified ?? true),
        updatedAt: serverTimestamp(),
      };
      if (lead.serviceFocus) {
        updatePayload.serviceFocus = clampStr(lead.serviceFocus, 100);
      }
      return updatePayload;
    };

    // Always record richer updates immediately so discovered emails/owners are never lost on snapshot/quota
    const nowIso = new Date().toISOString();
    const byDocId = new Map<string, Lead>();
    const byOrigId = new Map<string, Lead>();
    const byPlaceId = new Map<string, Lead>();
    const byCompanyKey = new Map<string, Lead>();
    const emailUpgradesToBridge: Lead[] = [];
    resolvedEntries.forEach(({ lead, docId }) => {
      const mergedLead: Lead = { ...lead, id: docId, saved: true, updatedAt: nowIso };
      byDocId.set(docId, mergedLead);
      byOrigId.set(lead.id, mergedLead);
      if (lead.placeId) byPlaceId.set(lead.placeId, mergedLead);
      const ck = buildCompanyLocationKey(lead);
      if (ck) byCompanyKey.set(ck, mergedLead);
      if (hasLeadEmail(mergedLead) || isRealOwnerName(mergedLead.ownerName)) {
        pendingEmailPatchesRef.current.set(docId, compactEmailLeadRecord(mergedLead));
      }
      if (hasLeadEmail(mergedLead)) {
        emailUpgradesToBridge.push(mergedLead);
      }
    });
    if (emailUpgradesToBridge.length > 0) {
      persistDiscoveredEmailLeads(emailUpgradesToBridge);
    }

    setLeads((prev) => {
      const next = prev.map((l) => {
        const ck = buildCompanyLocationKey(l);
        const match =
          byOrigId.get(l.id) ||
          byDocId.get(l.id) ||
          (l.placeId ? byPlaceId.get(l.placeId) : undefined) ||
          (ck ? byCompanyKey.get(ck) : undefined);
        return match ? { ...l, ...match, id: l.id, updatedAt: nowIso } : l;
      });
      leadsRef.current = next;
      persistLeadsCache(next);
      return next;
    });

    if (!user) {
      return {
        savedIds: resolvedEntries.map((e) => e.lead.id),
        failedIds: [],
        lastError: null,
      };
    }

    const savedIds: string[] = [];
    const failedIds: string[] = [];
    let lastError: string | null = null;
    let quotaHalted = false;
    const CHUNK_SIZE = 50;

    for (let i = 0; i < resolvedEntries.length && !quotaHalted; i += CHUNK_SIZE) {
      const chunk = resolvedEntries.slice(i, i + CHUNK_SIZE);
      try {
        const batch = writeBatch(db);
        for (const { lead, docId } of chunk) {
          const leadRef = doc(db, 'users', user.uid, 'leads', docId);
          const payload = buildSafeUpdatePayload(lead);
          const cachedRaw = cloudRawMapRef.current.get(docId);
          if (cachedRaw && isCloudDocValidForPartialUpdate(cachedRaw, user.uid, docId)) {
            batch.update(leadRef, payload);
          } else {
            batch.set(
              leadRef,
              buildLeadRepairPayload(
                cachedRaw,
                {
                  ...lead,
                  painPoints: payload.painPoints as string[],
                  verifiedSources: payload.verifiedSources as string[],
                },
                user.uid,
                docId
              )
            );
          }
        }
        await batch.commit();
        chunk.forEach(({ lead, docId }) => {
          savedIds.push(lead.id);
          pendingEmailPatchesRef.current.delete(docId);
        });
      } catch (batchErr: unknown) {
        if (isFirestoreQuotaError(batchErr)) {
          quotaHalted = true;
          lastError =
            'Firestore daily free-tier write quota exceeded (resets midnight Pacific). Updates saved locally in this browser.';
          for (let k = i; k < resolvedEntries.length; k += 1) {
            failedIds.push(resolvedEntries[k].lead.id);
          }
          break;
        }
        try {
          await ensureUserProfile(user);
        } catch {
          // continue attempting repairs
        }
        const PARALLEL_REPAIR_GROUP = 10;
        for (let j = 0; j < chunk.length && !quotaHalted; j += PARALLEL_REPAIR_GROUP) {
          const group = chunk.slice(j, j + PARALLEL_REPAIR_GROUP);
          await Promise.all(
            group.map(async ({ lead, docId }) => {
              const leadRef = doc(db, 'users', user.uid, 'leads', docId);
              const payload = buildSafeUpdatePayload(lead);
              try {
                await updateDoc(leadRef, payload);
                savedIds.push(lead.id);
                pendingEmailPatchesRef.current.delete(docId);
              } catch {
                try {
                  const existingSnap = await getDoc(leadRef);
                  if (existingSnap.exists()) {
                    const repaired = buildLeadRepairPayload(
                      existingSnap.data(),
                      {
                        ...lead,
                        painPoints: payload.painPoints as string[],
                        verifiedSources: payload.verifiedSources as string[],
                      },
                      user.uid,
                      docId
                    );
                    await setDoc(leadRef, repaired);
                  } else {
                    await setDoc(leadRef, buildLeadCreatePayload({ ...lead, id: docId }, user.uid, docId));
                  }
                  savedIds.push(lead.id);
                  pendingEmailPatchesRef.current.delete(docId);
                } catch (itemErr: unknown) {
                  if (isFirestoreQuotaError(itemErr)) {
                    quotaHalted = true;
                    lastError =
                      'Firestore daily free-tier write quota exceeded (resets midnight Pacific). Updates saved locally.';
                  } else if (!lastError) {
                    lastError = itemErr instanceof Error ? itemErr.message : String(itemErr);
                  }
                  failedIds.push(lead.id);
                  console.warn('Cloud batch update skipped lead:', docId, itemErr);
                }
              }
            })
          );
        }
      }
    }

    if (failedIds.length > 0) {
      const failedSet = new Set(failedIds);
      const unsyncedBackup = resolvedEntries
        .filter((e) => failedSet.has(e.lead.id))
        .map((e) => compactEmailLeadRecord({ ...e.lead, id: e.docId, saved: true }));
      if (unsyncedBackup.length > 0) {
        const existingSafety = readStoredLeads(LOCAL_LEADS_SAFETY_BACKUP_KEY);
        const mergedSafety = new Map<string, Lead>();
        existingSafety.forEach((l) => l?.id && mergedSafety.set(l.id, l));
        unsyncedBackup.forEach((l) => mergedSafety.set(l.id, l));
        safeSetLocalStorage(LOCAL_LEADS_SAFETY_BACKUP_KEY, JSON.stringify(Array.from(mergedSafety.values())));
      }
    }

    const syncedDocs = resolvedEntries
      .filter((e) => !failedIds.includes(e.lead.id))
      .map((e) => e.docId);
    if (syncedDocs.length > 0) {
      removeDiscoveredEmailIds(syncedDocs);
    }

    return { savedIds, failedIds, lastError };
  };

  const addTemplate = async (template: Template) => {
    const docId = sanitizeDocId(template.id, 'tpl');
    const normalized: Template = { ...template, id: docId, isDefault: false };

    if (!user) {
      setCustomTemplates((prev) => {
        const next = [normalized, ...prev];
        safeSetLocalStorage(LOCAL_TEMPLATES_KEY, JSON.stringify(next));
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/templates/${docId}`;
    const payload: Record<string, unknown> = {
      id: docId,
      ownerUid: user.uid,
      name: clampStr(template.name, 160, 'Custom Template'),
      subject: clampStr(template.subject, 240, 'Quick question'),
      emailBody: clampStr(template.emailBody, 6000, 'Hi {ownerName},'),
      linkedinMessage: clampStr(template.linkedinMessage, 2000, ''),
      isDefault: false,
      description: clampStr(template.description, 500, ''),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (template.specialtyFocus) {
      payload.specialtyFocus = clampStr(template.specialtyFocus, 80);
    }
    if (template.serviceFocus) {
      payload.serviceFocus = clampStr(template.serviceFocus, 100);
    }

    try {
      await setDoc(doc(db, 'users', user.uid, 'templates', docId), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const updateTemplate = async (template: Template) => {
    const docId = sanitizeDocId(template.id, 'tpl');
    const normalized: Template = {
      ...template,
      id: docId,
      isDefault: false,
      updatedAt: new Date().toISOString(),
    };

    if (!user) {
      setCustomTemplates((prev) => {
        const next = prev.map((t) => (t.id === template.id || t.id === docId ? normalized : t));
        safeSetLocalStorage(LOCAL_TEMPLATES_KEY, JSON.stringify(next));
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/templates/${docId}`;
    const ref = doc(db, 'users', user.uid, 'templates', docId);
    const updatePayload: Record<string, unknown> = {
      name: clampStr(template.name, 160, 'Custom Template'),
      subject: clampStr(template.subject, 240, 'Quick question'),
      emailBody: clampStr(template.emailBody, 6000, 'Hi {ownerName},'),
      linkedinMessage: clampStr(template.linkedinMessage, 2000, ''),
      specialtyFocus: template.specialtyFocus ? clampStr(template.specialtyFocus, 80) : '',
      serviceFocus: template.serviceFocus ? clampStr(template.serviceFocus, 100) : '',
      description: clampStr(template.description, 500, ''),
      updatedAt: serverTimestamp(),
    };

    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, updatePayload);
      } else {
        await ensureUserProfile(user);
        await setDoc(ref, {
          id: docId,
          ownerUid: user.uid,
          ...updatePayload,
          isDefault: false,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const removeTemplate = async (id: string) => {
    const docId = sanitizeDocId(id, 'tpl');
    if (!user) {
      setCustomTemplates((prev) => {
        const next = prev.filter((t) => t.id !== id && t.id !== docId);
        safeSetLocalStorage(LOCAL_TEMPLATES_KEY, JSON.stringify(next));
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/templates/${docId}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'templates', docId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const saveOutreachActivity = async (activity: Omit<OutreachActivity, 'updatedAt'>) => {
    const docId = sanitizeDocId(activity.id, 'act');
    const safeLeadId = sanitizeDocId(activity.leadId, 'lead');

    if (!user) {
      const localRecord: OutreachActivity = {
        ...activity,
        id: docId,
        leadId: safeLeadId,
        updatedAt: new Date().toISOString(),
      };
      setActivities((prev) => {
        const filtered = prev.filter((a) => a.id !== docId);
        const next = [localRecord, ...filtered];
        safeSetLocalStorage(LOCAL_ACTIVITIES_KEY, JSON.stringify(next));
        return next;
      });
      return;
    }

    const path = `users/${user.uid}/activities/${docId}`;
    const ref = doc(db, 'users', user.uid, 'activities', docId);
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          templateId: clampStr(activity.templateId, 128, 'custom'),
          emailDraft: clampStr(activity.emailDraft, 8000, ''),
          linkedinDraft: clampStr(activity.linkedinDraft, 3000, ''),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id: docId,
          ownerUid: user.uid,
          leadId: safeLeadId,
          companyName: clampStr(activity.companyName, 200, 'Company'),
          templateId: clampStr(activity.templateId, 128, 'custom'),
          emailDraft: clampStr(activity.emailDraft, 8000, ''),
          linkedinDraft: clampStr(activity.linkedinDraft, 3000, ''),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const syncDiscoveredEmailLeads = async (
    extraCandidateLeads: Lead[] = []
  ): Promise<SyncEmailsResult> => {
    const safetyBackup = readStoredLeads(LOCAL_LEADS_SAFETY_BACKUP_KEY).filter((l) => l && hasLeadEmail(l));
    const discoveredBridge = readDiscoveredEmailLeads();
    const pendingPatches: Lead[] = [...pendingEmailPatchesRef.current.values()].filter((l) => l && hasLeadEmail(l));
    const idbLeads = (await readLeadsFromIdb(LOCAL_LEADS_KEY)).filter((l) => l && hasLeadEmail(l));

    const dedupMap = new Map<string, Lead>();
    [...extraCandidateLeads, ...pendingPatches, ...discoveredBridge, ...safetyBackup, ...idbLeads].forEach((cand) => {
      if (!cand || !hasLeadEmail(cand)) return;
      const docId = sanitizeDocId(cand.id, 'lead');
      const prev = dedupMap.get(docId);
      dedupMap.set(docId, prev ? mergeRicherLeadFields(prev, cand) : { ...cand, id: docId });
    });
    const allCandidates = Array.from(dedupMap.values());

    const beforeEmailCount = leadsRef.current.filter((l) => hasLeadEmail(l)).length;
    const beforeLeadCount = leadsRef.current.length;

    const totalSynced = allCandidates.length > 0 ? await saveLeadsBatch(allCandidates) : 0;
    let cloudReport: SyncDiagnostics | null = null;
    if (user) {
      cloudReport = await syncLocalToCloudNow();
    }

    const afterEmailCount = leadsRef.current.filter((l) => hasLeadEmail(l)).length;
    const afterLeadCount = leadsRef.current.length;
    const addedCount = Math.max(0, afterLeadCount - beforeLeadCount);
    const emailDelta = Math.max(0, afterEmailCount - beforeEmailCount);
    const upgradedCount = Math.max(0, emailDelta - addedCount);

    const cloudConfirmed = !user || (cloudReport !== null && cloudReport.skippedCount === 0);
    if (cloudConfirmed) {
      try {
        localStorage.removeItem(LOCAL_DISCOVERED_EMAILS_KEY);
        pendingEmailPatchesRef.current.clear();
        emitDiscoveredEmailsUpdated();
      } catch {
        // ignore
      }
    }

    return {
      addedCount,
      upgradedCount,
      totalSynced: Math.max(totalSynced, emailDelta, cloudReport?.uploadedCount || 0),
      cloudSynced: Boolean(user),
    };
  };

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        syncStatus,
        syncNotice,
        syncProgress,
        syncDiagnostics,
        authError,
        clearAuthError,
        leads,
        customTemplates,
        activities,
        senderProfile,
        hasGmailAccess: Boolean(gmailAccessToken),
        hasGmailReadAccess: Boolean(gmailReadAccessToken),
        gmailSenderEmail,
        signInWithGoogle,
        connectGmailAccess,
        connectGmailReadAccess,
        disconnectGmailSender,
        sendEmailViaGmail,
        checkGmailDeliveryReport,
        signOutUser,
        syncLocalToCloudNow,
        cancelCloudSync,
        syncDiscoveredEmailLeads,
        importLeadsBackup,
        updateSenderProfile,
        saveLead,
        saveLeadsBatch,
        removeLead,
        bulkRemoveLeads,
        updateLeadStatus,
        bulkUpdateLeadStatus,
        updateLeadNotes,
        updateLeadRetainer,
        updateLeadDetails,
        batchUpdateLeadDetails,
        addTemplate,
        updateTemplate,
        removeTemplate,
        saveOutreachActivity,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebaseWorkspace() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseWorkspace must be used within a FirebaseProvider');
  }
  return ctx;
}
