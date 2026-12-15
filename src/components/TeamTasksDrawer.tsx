import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X, CheckSquare, Plus, Calendar, MessageSquare, Send, Trash2, Edit3,
  CheckCircle2, Clock, Circle, Mail, UserPlus, Search, FolderOpen, ArrowRight, Check
} from 'lucide-react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Project, PhaseId, GoogleUserProfile } from '../types';
import { DEFAULT_SENDER_PROFILES, getStoredSenderProfiles } from '../data/senderProfiles';
import { googleAuthService } from '../services/googleAuthService';
import { gmailApiService } from '../services/gmailApiService';

export type TaskPriority = 'Normal' | 'High' | 'Urgent';
export type TaskStatus = 'To Do' | 'In Progress' | 'Completed';

export interface ZenithTeamMember { id: string; name: string; email: string; role?: string; }
export interface TaskNoteItem { id: string; authorName: string; authorEmail: string; text: string; timestamp: string; }

export interface ZenithTeamTask {
  id: string;
  title: string;
  description: string;
  assigneeName: string;
  assigneeEmail: string;
  createdByName: string;
  createdByEmail: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string;
  projectId?: string;
  projectName?: string;
  projectCode?: string;
  phaseId?: PhaseId | '';
  scopeId?: string;
  scopeName?: string;
  notes: TaskNoteItem[];
  emailNotifiedAt?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

const TASKS_DOC_ID = 'zenith_team_tasks_v1';
const TASKS_CACHE_KEY = 'zenith_team_tasks_cache_v1';
const CLS_INPUT = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500';
const CLS_SELECT_SM = 'w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-500';

const BUILTIN_MEMBERS: ZenithTeamMember[] = [
  { id: 'tm-shanice', name: 'Shanice Morton', email: 'shanice@thezenithgroup.ca', role: 'Project Estimator' },
  { id: 'tm-nadia', name: 'Nadia Nazari', email: 'nadia@thezenithgroup.ca', role: 'Project Coordinator / Estimator' }
];

function formatShortDate(ymd: string): string {
  if (!ymd) return '';
  const p = ymd.split('-').map(Number);
  if (p.length !== 3 || p.some(isNaN)) return ymd;
  return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatNoteTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function getDueStatus(dueDate: string, status: TaskStatus): 'overdue' | 'today' | 'upcoming' | 'none' {
  if (!dueDate || status === 'Completed') return 'none';
  const n = new Date();
  const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  return dueDate < today ? 'overdue' : dueDate === today ? 'today' : 'upcoming';
}

export const TeamTasksHeaderButton: React.FC<{ variant?: 'dark' | 'light' }> = ({ variant = 'light' }) => {
  const [counts, setCounts] = useState({ myOpen: 0, totalOpen: 0 });
  useEffect(() => {
    const onUpd = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d) setCounts({ myOpen: d.myOpen || 0, totalOpen: d.totalOpen || 0 });
    };
    window.addEventListener('zenith_tasks_count_updated', onUpd);
    window.dispatchEvent(new CustomEvent('zenith_tasks_request_count'));
    return () => window.removeEventListener('zenith_tasks_count_updated', onUpd);
  }, []);

  const badge = counts.myOpen > 0 ? counts.myOpen : counts.totalOpen;
  return (
    <button
      type="button"
      data-zenith-tasks-header-btn="true"
      onClick={() => window.dispatchEvent(new CustomEvent('zenith_open_team_tasks'))}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-2xs border ${
        variant === 'dark' ? 'bg-slate-800 hover:bg-slate-700 text-white border-slate-700' : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-200 hover:border-slate-300'
      }`}
      title="Open Zenith Team Tasks & Assignments"
    >
      <CheckSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
      <span>Team Tasks</span>
      {badge > 0 && (
        <span className={`px-1.5 py-0.5 text-[10px] font-extrabold rounded-full leading-none ${counts.myOpen > 0 ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'}`}>
          {badge}
        </span>
      )}
    </button>
  );
};

interface TeamTasksSystemProps {
  projects: Project[];
  activeProject: Project | null;
  activePhase: PhaseId;
  onNavigateToProjectScope?: (projectId: string, phaseId?: PhaseId) => void;
  onNotify?: (message: string) => void;
}

export const TeamTasksSystem: React.FC<TeamTasksSystemProps> = ({
  projects, activeProject, activePhase, onNavigateToProjectScope, onNotify
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [hasHeaderBtn, setHasHeaderBtn] = useState(true);

  const [tasks, setTasks] = useState<ZenithTeamTask[]>(() => {
    try { return JSON.parse(localStorage.getItem(TASKS_CACHE_KEY) || '{}').tasks || []; } catch { return []; }
  });
  const [customMembers, setCustomMembers] = useState<ZenithTeamMember[]>(() => {
    try { return JSON.parse(localStorage.getItem(TASKS_CACHE_KEY) || '{}').customMembers || []; } catch { return []; }
  });

  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(() => googleAuthService.getCurrentUser());
  const [storedProfiles, setStoredProfiles] = useState(() => getStoredSenderProfiles());

  useEffect(() => {
    const sync = () => { setGoogleUser(googleAuthService.getCurrentUser()); setStoredProfiles(getStoredSenderProfiles()); };
    window.addEventListener('zenith_auth_state_changed', sync);
    window.addEventListener('zenith_sender_profiles_updated', sync);
    return () => {
      window.removeEventListener('zenith_auth_state_changed', sync);
      window.removeEventListener('zenith_sender_profiles_updated', sync);
    };
  }, []);

  const teamMembers = useMemo<ZenithTeamMember[]>(() => {
    const map = new Map<string, ZenithTeamMember>();
    const add = (m: ZenithTeamMember) => {
      const em = (m.email || '').trim().toLowerCase();
      if (!em || !em.includes("@")) return;
      const cur = map.get(em);
      if (!cur) map.set(em, { id: m.id || `tm-${em}`, name: (m.name || em.split("@")[0]).trim(), email: em, role: m.role });
      else if ((!cur.name || cur.name === em) && m.name) map.set(em, { ...cur, name: m.name.trim(), role: m.role || cur.role });
    };
    BUILTIN_MEMBERS.forEach(add);
    (DEFAULT_SENDER_PROFILES || []).forEach((p) => add({ id: p.id, name: p.name, email: p.email, role: p.role }));
    (storedProfiles || []).forEach((p) => add({ id: p.id, name: p.name, email: p.email, role: p.role }));
    (customMembers || []).forEach(add);
    if (googleUser?.email) add({ id: `tm-${googleUser.email}`, name: googleUser.name || googleUser.email, email: googleUser.email });
    return Array.from(map.values());
  }, [storedProfiles, customMembers, googleUser]);

  const [viewerEmail, setViewerEmail] = useState<string>(() => {
    const u = googleAuthService.getCurrentUser();
    return u?.email ? u.email.toLowerCase() : (localStorage.getItem('zenith_tasks_viewer_email') || 'shanice@thezenithgroup.ca');
  });

  useEffect(() => {
    if (googleUser?.email) {
      const em = googleUser.email.toLowerCase();
      setViewerEmail(em);
      localStorage.setItem('zenith_tasks_viewer_email', em);
    }
  }, [googleUser?.email]);

  const activeViewer = useMemo<ZenithTeamMember>(
    () => teamMembers.find((m) => m.email.toLowerCase() === viewerEmail.toLowerCase()) || teamMembers[0] || BUILTIN_MEMBERS[0],
    [teamMembers, viewerEmail]
  );

  useEffect(() => {
    if (!db) return;
    return onSnapshot(doc(db, 'records', TASKS_DOC_ID), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() as any;
      const nt = Array.isArray(d?.tasks) ? d.tasks : [];
      const nm = Array.isArray(d?.customMembers) ? d.customMembers : [];
      setTasks(nt);
      setCustomMembers(nm);
      try { localStorage.setItem(TASKS_CACHE_KEY, JSON.stringify({ tasks: nt, customMembers: nm })); } catch {}
    }, (err) => console.warn('[TeamTasks] Sync notice:', err));
  }, []);

  const persistData = useCallback(async (nt: ZenithTeamTask[], nm: ZenithTeamMember[]) => {
    setTasks(nt);
    setCustomMembers(nm);
    try { localStorage.setItem(TASKS_CACHE_KEY, JSON.stringify({ tasks: nt, customMembers: nm })); } catch {}
    if (db) {
      try {
        const clean = JSON.parse(JSON.stringify({ recordKey: TASKS_DOC_ID, tasks: nt, customMembers: nm, updatedAt: new Date().toISOString(), lastModifiedBy: activeViewer.email }));
        await setDoc(doc(db, 'records', TASKS_DOC_ID), clean, { merge: true });
      } catch (err) {
        console.warn('[TeamTasks] Save notice:', err);
        onNotify?.('Saved locally — sign in with Google to sync tasks to cloud.');
      }
    }
  }, [activeViewer.email, onNotify]);

  const myOpenCount = useMemo(() => tasks.filter((t) => t.status !== 'Completed' && t.assigneeEmail.toLowerCase() === activeViewer.email.toLowerCase()).length, [tasks, activeViewer.email]);
  const totalOpenCount = useMemo(() => tasks.filter((t) => t.status !== 'Completed').length, [tasks]);
  const assignedByMeCount = useMemo(() => tasks.filter((t) => t.status !== 'Completed' && t.createdByEmail.toLowerCase() === activeViewer.email.toLowerCase()).length, [tasks, activeViewer.email]);

  const broadcastCounts = useCallback(() => {
    window.dispatchEvent(new CustomEvent('zenith_tasks_count_updated', { detail: { myOpen: myOpenCount, totalOpen: totalOpenCount } }));
  }, [myOpenCount, totalOpenCount]);

  useEffect(() => { broadcastCounts(); }, [broadcastCounts]);
  useEffect(() => {
    window.addEventListener('zenith_tasks_request_count', broadcastCounts);
    return () => window.removeEventListener('zenith_tasks_request_count', broadcastCounts);
  }, [broadcastCounts]);

  useEffect(() => {
    const check = () => setHasHeaderBtn(Boolean(document.querySelector('[data-zenith-tasks-header-btn="true"]')));
    check();
    const id = setInterval(check, 1500);
    return () => clearInterval(id);
  }, [activeProject?.id, isOpen]);

  const [viewFilter, setViewFilter] = useState<'my_tasks' | 'assigned_by_me' | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'open' | 'To Do' | 'In Progress' | 'Completed' | 'all'>('open');
  const [memberFilter, setMemberFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [initialNoteText, setInitialNoteText] = useState('');
  const [assigneeEmail, setAssigneeEmail] = useState('nadia@thezenithgroup.ca');
  const [priority, setPriority] = useState<TaskPriority>('Normal');
  const [dueDate, setDueDate] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedPhaseId, setSelectedPhaseId] = useState<PhaseId | ''>('');
  const [selectedScopeId, setSelectedScopeId] = useState('');
  const [sendEmailOnSave, setSendEmailOnSave] = useState(true);
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);

  const [isAddingMember, setIsAddingMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');

  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [editingNote, setEditingNote] = useState<{ taskId: string; noteId: string; text: string } | null>(null);

  const openNewTaskForm = useCallback((prefill?: { projectId?: string; phaseId?: PhaseId; scopeId?: string }) => {
    setEditingTaskId(null); setTitle(''); setDescription(''); setInitialNoteText('');
    const other = teamMembers.find((m) => m.email.toLowerCase() !== activeViewer.email.toLowerCase()) || activeViewer;
    setAssigneeEmail(other.email); setPriority('Normal'); setDueDate('');
    const pid = prefill?.projectId ?? activeProject?.id ?? '';
    setSelectedProjectId(pid);
    setSelectedPhaseId(prefill?.phaseId ?? (pid ? activePhase : ''));
    setSelectedScopeId(prefill?.scopeId ?? '');
    setSendEmailOnSave(true); setIsFormOpen(true);
  }, [teamMembers, activeViewer, activeProject?.id, activePhase]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent).detail;
      setIsOpen(true);
      if (d?.openForm) openNewTaskForm(d);
    };
    window.addEventListener('zenith_open_team_tasks', onOpen);
    return () => window.removeEventListener('zenith_open_team_tasks', onOpen);
  }, [openNewTaskForm]);

  const formProject = useMemo(() => projects.find((p) => p.id === selectedProjectId) || null, [projects, selectedProjectId]);
  const formScopes = useMemo(() => {
    if (!formProject) return [];
    const list = formProject.scopes || [];
    return selectedPhaseId ? list.filter((s) => s.phaseId === selectedPhaseId) : list;
  }, [formProject, selectedPhaseId]);

  const setDuePreset = (days: number) => {
    const d = new Date(); d.setDate(d.getDate() + days);
    setDueDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  };

  const sendTaskEmail = async (task: ZenithTeamTask): Promise<boolean> => {
    if (!task.assigneeEmail.includes("@")) return false;
    setSendingEmailId(task.id);
    try {
      let token = googleAuthService.getAccessToken();
      if (!token) {
        const res = await googleAuthService.signInWithGoogle();
        if (res?.accessToken) { token = res.accessToken; setGoogleUser(res.user); }
      }
      if (!token) {
        onNotify?.('Task saved! Sign in with your @thezenithgroup.ca account to email notifications.');
        return false;
      }

      const prioTag = task.priority !== 'Normal' ? ` [${task.priority.toUpperCase()}]` : '';
      const projTag = task.projectCode || task.projectName ? `${task.projectCode || task.projectName}: ` : '';
      const subject = `Task Assigned${prioTag}: ${projTag}${task.title}`;
      const prioColor = task.priority === 'Urgent' ? '#dc2626' : task.priority === 'High' ? '#d97706' : '#2563eb';
      const projLi = task.projectName ? `<li><strong>Project:</strong> ${task.projectName}${task.projectCode ? ` (${task.projectCode})` : ''}${task.phaseId ? ` &bull; Phase ${task.phaseId}` : ''}${task.scopeName ? ` &bull; Scope: ${task.scopeName}` : ''}</li>` : '';
      const dueLi = task.dueDate ? `<li><strong>Due Date:</strong> <span style="color:#991b1b;font-weight:bold;">${formatShortDate(task.dueDate)}</span></li>` : '';
      const descHtml = task.description.trim() ? `<h3 style="color:#3f512b;">Task Instructions &amp; Details</h3><div style="background:#f8fafc;border-left:4px solid #3f512b;padding:12px 16px;margin:12px 0 20px;border-radius:4px;color:#0f172a;font-size:13px;line-height:1.6;font-weight:600;">${task.description.trim().replace(/\n/g, '<br>')}</div>` : '';
      const notesHtml = task.notes?.length ? `<h3 style="color:#3f512b;">Task Notes (${task.notes.length})</h3><div style="background:#fffbeb;border-left:4px solid #d97706;padding:12px 16px;margin:12px 0 20px;border-radius:4px;color:#1e293b;font-size:13px;line-height:1.6;">${task.notes.map((n) => `<div style="margin-bottom:8px;"><strong>${n.authorName}</strong> <span style="color:#64748b;font-size:11px;">(${formatNoteTime(n.timestamp)})</span>:<br>${n.text.replace(/\n/g, '<br>')}</div>`).join('')}</div>` : '';
      const senderName = googleUser?.name || activeViewer.name || 'Zenith Team';
      const senderEmail = googleUser?.email || activeViewer.email || 'shanice@thezenithgroup.ca';

      const htmlBody = `<p>Hello ${task.assigneeName.split(' ')[0] || 'Team'},</p>
<p><strong>${task.createdByName}</strong> assigned a task to you in the <strong>Zenith Tender Tracker</strong>.</p>
<h3 style="color:#3f512b;">Task Overview</h3>
<ul>
  <li><strong>Task:</strong> ${task.title}</li>
  <li><strong>Assigned To:</strong> ${task.assigneeName} (${task.assigneeEmail})</li>
  <li><strong>Priority:</strong> <span style="color:${prioColor};font-weight:bold;">${task.priority}</span></li>
  <li><strong>Status:</strong> ${task.status}</li>
  ${dueLi}${projLi}
</ul>
${descHtml}${notesHtml}
<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:20px 0;">
  <tr><td><a href="https://tenders.thezenithgroup.ca/" style="background-color:#2563eb;background:#2563eb;color:#ffffff;padding:12px 20px;text-decoration:none;border-radius:4px;display:inline-block;font-weight:bold;font-size:14px;">📋 Open Zenith Tender Tracker</a></td></tr>
</table>
<p>Best Regards,</p><br><strong>${senderName.toUpperCase()}</strong><br>e. ${senderEmail}<br>w. thezenithgroup.ca`;

      const res = await gmailApiService.sendSingleEmail(token, { to: task.assigneeEmail, senderName, senderEmail, subject, htmlBody });
      if (res.status === 'success') { onNotify?.(`Gmail notification sent to ${task.assigneeName}.`); return true; }
      onNotify?.(`Task saved (email notice: ${res.message || 'Check Google sign-in'}).`);
      return false;
    } catch (err: any) {
      onNotify?.(`Task saved (email notice: ${err?.message || 'Unable to send'}).`);
      return false;
    } finally { setSendingEmailId(null); }
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = new Date().toISOString();
    const assignee = teamMembers.find((m) => m.email.toLowerCase() === assigneeEmail.toLowerCase()) || { id: `tm-${assigneeEmail}`, name: assigneeEmail.split("@")[0] || 'Team Member', email: assigneeEmail };
    const proj = projects.find((p) => p.id === selectedProjectId);
    const scope = proj?.scopes?.find((s) => s.id === selectedScopeId);

    if (editingTaskId) {
      const cur = tasks.find((t) => t.id === editingTaskId);
      if (!cur) return;
      const updated: ZenithTeamTask = {
        ...cur, title: title.trim(), description: description.trim(), assigneeName: assignee.name, assigneeEmail: assignee.email,
        priority, dueDate, projectId: proj?.id || '', projectName: proj?.name || '', projectCode: proj?.code || '',
        phaseId: scope?.phaseId || selectedPhaseId || '', scopeId: scope?.id || '', scopeName: scope?.name || '', updatedAt: now
      };
      let next = tasks.map((t) => (t.id === editingTaskId ? updated : t));
      await persistData(next, customMembers);
      setIsFormOpen(false); setEditingTaskId(null);
      if (sendEmailOnSave && (await sendTaskEmail(updated))) {
        next = next.map((t) => (t.id === updated.id ? { ...t, emailNotifiedAt: new Date().toISOString() } : t));
        await persistData(next, customMembers);
      } else if (!sendEmailOnSave) onNotify?.('Task updated.');
      return;
    }

    const initNotes: TaskNoteItem[] = initialNoteText.trim()
      ? [{ id: `tnote-${Date.now()}`, authorName: activeViewer.name, authorEmail: activeViewer.email, text: initialNoteText.trim(), timestamp: now }]
      : [];

    const created: ZenithTeamTask = {
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(), description: description.trim(), assigneeName: assignee.name, assigneeEmail: assignee.email,
      createdByName: activeViewer.name, createdByEmail: activeViewer.email, priority, status: 'To Do', dueDate,
      projectId: proj?.id || '', projectName: proj?.name || '', projectCode: proj?.code || '',
      phaseId: scope?.phaseId || selectedPhaseId || '', scopeId: scope?.id || '', scopeName: scope?.name || '',
      notes: initNotes, createdAt: now, updatedAt: now
    };

    let next = [created, ...tasks];
    await persistData(next, customMembers);
    setIsFormOpen(false);
    if (initNotes.length > 0) setExpandedNotes((prev) => ({ ...prev, [created.id]: true }));
    if (sendEmailOnSave && (await sendTaskEmail(created))) {
      next = next.map((t) => (t.id === created.id ? { ...t, emailNotifiedAt: new Date().toISOString() } : t));
      await persistData(next, customMembers);
    } else if (!sendEmailOnSave) onNotify?.(`Task assigned to ${assignee.name}.`);
  };

  const handleStatusChange = async (taskId: string, nextStatus: TaskStatus) => {
    const now = new Date().toISOString();
    await persistData(tasks.map((t) => (t.id === taskId ? { ...t, status: nextStatus, updatedAt: now, completedAt: nextStatus === 'Completed' ? now : undefined } : t)), customMembers);
  };

  const handleAddNote = async (taskId: string) => {
    const text = (noteDrafts[taskId] || '').trim();
    if (!text) return;
    const now = new Date().toISOString();
    const note: TaskNoteItem = { id: `tnote-${Date.now()}`, authorName: activeViewer.name, authorEmail: activeViewer.email, text, timestamp: now };
    setNoteDrafts((prev) => ({ ...prev, [taskId]: '' }));
    setExpandedNotes((prev) => ({ ...prev, [taskId]: true }));
    await persistData(tasks.map((t) => (t.id === taskId ? { ...t, notes: [...(t.notes || []), note], updatedAt: now } : t)), customMembers);
  };

  const handleSaveNoteEdit = async () => {
    if (!editingNote || !editingNote.text.trim()) return;
    const now = new Date().toISOString();
    const next = tasks.map((t) => t.id === editingNote.taskId ? { ...t, notes: (t.notes || []).map((n) => (n.id === editingNote.noteId ? { ...n, text: editingNote.text.trim() } : n)), updatedAt: now } : t);
    setEditingNote(null);
    await persistData(next, customMembers);
  };

  const handleDeleteNote = async (taskId: string, noteId: string) => {
    await persistData(tasks.map((t) => (t.id === taskId ? { ...t, notes: (t.notes || []).filter((n) => n.id !== noteId), updatedAt: new Date().toISOString() } : t)), customMembers);
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newMemberName.trim();
    const email = newMemberEmail.trim().toLowerCase();
    if (!name || !email.includes("@")) return;
    await persistData(tasks, [...customMembers.filter((m) => m.email.toLowerCase() !== email), { id: `tm-${Date.now()}`, name, email }]);
    setAssigneeEmail(email); setNewMemberName(''); setNewMemberEmail(''); setIsAddingMember(false);
    onNotify?.(`Added ${name} to Zenith Team Assignees.`);
  };

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pRank: Record<TaskPriority, number> = { Urgent: 0, High: 1, Normal: 2 };
    return tasks
      .filter((t) => {
        if (viewFilter === 'my_tasks' && t.assigneeEmail.toLowerCase() !== activeViewer.email.toLowerCase()) return false;
        if (viewFilter === 'assigned_by_me' && t.createdByEmail.toLowerCase() !== activeViewer.email.toLowerCase()) return false;
        if (memberFilter !== 'ALL' && t.assigneeEmail.toLowerCase() !== memberFilter.toLowerCase()) return false;
        if (statusFilter === 'open' && t.status === 'Completed') return false;
        if (statusFilter !== 'open' && statusFilter !== 'all' && t.status !== statusFilter) return false;
        if (q) {
          const hay = [t.title, t.description, t.assigneeName, t.createdByName, t.projectName, t.projectCode, t.scopeName, ...(t.notes || []).map((n) => n.text)].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if ((a.status === 'Completed') !== (b.status === 'Completed')) return a.status === 'Completed' ? 1 : -1;
        const ao = getDueStatus(a.dueDate, a.status) === 'overdue' ? 0 : 1;
        const bo = getDueStatus(b.dueDate, b.status) === 'overdue' ? 0 : 1;
        if (ao !== bo) return ao - bo;
        if (pRank[a.priority] !== pRank[b.priority]) return pRank[a.priority] - pRank[b.priority];
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate !== b.dueDate) return a.dueDate ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [tasks, viewFilter, activeViewer.email, memberFilter, statusFilter, searchQuery]);

  return (
    <>
      {!hasHeaderBtn && !isOpen && (
        <button type="button" onClick={() => setIsOpen(true)} className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-full shadow-xl border border-slate-700 text-xs font-extrabold cursor-pointer">
          <CheckSquare className="w-4 h-4 text-emerald-400" />
          <span>Team Tasks</span>
          {(myOpenCount > 0 || totalOpenCount > 0) && (
            <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full ${myOpenCount > 0 ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-200'}`}>
              {myOpenCount > 0 ? `${myOpenCount} Mine` : totalOpenCount}
            </span>
          )}
        </button>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs">
          <div className="fixed inset-0" onClick={() => setIsOpen(false)} />
          <div className="relative z-10 w-full max-w-2xl bg-slate-50 h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-600 rounded-xl shadow-md"><CheckSquare className="w-5 h-5 text-white" /></div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-extrabold tracking-tight">Zenith Team Tasks</h2>
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-full">Live Sync</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-300 mt-0.5">
                    <span>Viewing as:</span>
                    <select value={activeViewer.email} onChange={(e) => { setViewerEmail(e.target.value); localStorage.setItem('zenith_tasks_viewer_email', e.target.value); }} className="bg-slate-800 text-white font-bold text-[11px] px-2 py-0.5 rounded border border-slate-700 focus:outline-none cursor-pointer">
                      {teamMembers.map((m) => <option key={m.email} value={m.email}>{m.name} ({m.email})</option>)}
                    </select>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => (isFormOpen && !editingTaskId ? setIsFormOpen(false) : openNewTaskForm())} className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-extrabold cursor-pointer shadow-sm">
                  <Plus className="w-4 h-4" /><span>Assign Task</span>
                </button>
                <button type="button" onClick={() => setIsOpen(false)} className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer"><X className="w-5 h-5" /></button>
              </div>
            </div>

            <div className="bg-white px-5 pt-3 pb-2.5 border-b border-slate-200 space-y-2.5 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                  {([
                    ['my_tasks', 'My Tasks', myOpenCount],
                    ['assigned_by_me', 'Assigned by Me', assignedByMeCount],
                    ['all', 'All Team Tasks', totalOpenCount]
                  ] as const).map(([key, label, cnt]) => (
                    <button key={key} type="button" onClick={() => setViewFilter(key)} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 ${viewFilter === key ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}>
                      <span>{label}</span>
                      <span className={`px-1.5 py-0.5 text-[10px] rounded-full font-extrabold ${key === 'my_tasks' && cnt > 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-700'}`}>{cnt}</span>
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setIsAddingMember(!isAddingMember)} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 border border-slate-200 rounded-lg cursor-pointer">
                  <UserPlus className="w-3.5 h-3.5 text-blue-600" /><span>+ Team Member</span>
                </button>
              </div>

              {isAddingMember && (
                <form onSubmit={handleAddMember} className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">Full Name</label>
                    <input type="text" required value={newMemberName} onChange={(e) => setNewMemberName(e.target.value)} placeholder="e.g. Alex Chen" className={CLS_SELECT_SM} />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">Zenith Email</label>
                    <input type="email" required value={newMemberEmail} onChange={(e) => setNewMemberEmail(e.target.value)} placeholder="name@thezenithgroup.ca" className={CLS_SELECT_SM} />
                  </div>
                  <div className="sm:col-span-3 flex items-center gap-1.5">
                    <button type="submit" className="flex-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg cursor-pointer">Save</button>
                    <button type="button" onClick={() => setIsAddingMember(false)} className="px-2 py-1.5 text-xs font-bold text-slate-500 cursor-pointer">Cancel</button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-6 relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search tasks, notes, projects, or scopes..." className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div className="sm:col-span-3">
                  <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700">
                    <option value="open">Open ({totalOpenCount})</option>
                    <option value="To Do">To Do</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Completed">Completed</option>
                    <option value="all">All Statuses</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <select value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)} className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700">
                    <option value="ALL">All Assignees</option>
                    {teamMembers.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {isFormOpen && (
                <form onSubmit={handleSaveTask} className="bg-white border-2 border-blue-200 rounded-2xl p-4 shadow-md space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-blue-800">{editingTaskId ? 'Edit Task Assignment' : 'New Team Task Assignment'}</h3>
                    <button type="button" onClick={() => { setIsFormOpen(false); setEditingTaskId(null); }} className="text-xs font-bold text-slate-400 hover:text-slate-700 cursor-pointer">Close</button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Task Title <span className="text-rose-500">*</span></label>
                    <input type="text" required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Confirm revised drywall quote & inclusions with Young Eagle" className={CLS_INPUT} />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Assign To</label>
                      <select value={assigneeEmail} onChange={(e) => setAssigneeEmail(e.target.value)} className={`${CLS_INPUT} font-bold`}>
                        {teamMembers.map((m) => <option key={m.email} value={m.email}>{m.name} ({m.email})</option>)}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Priority</label>
                      <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className={`${CLS_INPUT} font-bold`}>
                        <option value="Normal">Normal</option>
                        <option value="High">High</option>
                        <option value="Urgent">Urgent</option>
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-slate-700">Due Date</label>
                        <div className="flex items-center gap-1 text-[10px] font-bold text-blue-600">
                          <button type="button" onClick={() => setDuePreset(0)} className="hover:underline cursor-pointer">Today</button><span>•</span>
                          <button type="button" onClick={() => setDuePreset(1)} className="hover:underline cursor-pointer">+1d</button><span>•</span>
                          <button type="button" onClick={() => setDuePreset(3)} className="hover:underline cursor-pointer">+3d</button>
                        </div>
                      </div>
                      <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={CLS_INPUT} />
                    </div>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                    <label className="block text-[11px] font-bold text-slate-700">Linked Project / Phase / Scope (Optional)</label>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-5">
                        <select value={selectedProjectId} onChange={(e) => { setSelectedProjectId(e.target.value); setSelectedScopeId(''); }} className={CLS_SELECT_SM}>
                          <option value="">General (No Specific Project)</option>
                          {projects.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.code})</option>)}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <select value={selectedPhaseId} disabled={!selectedProjectId} onChange={(e) => { setSelectedPhaseId(e.target.value as PhaseId | ''); setSelectedScopeId(''); }} className={CLS_SELECT_SM}>
                          <option value="">All Phases</option>
                          <option value="1A">Phase 1A</option><option value="1B">Phase 1B</option><option value="2A">Phase 2A</option><option value="2B">Phase 2B</option><option value="3">Phase 3</option>
                        </select>
                      </div>
                      <div className="sm:col-span-4">
                        <select value={selectedScopeId} disabled={!selectedProjectId} onChange={(e) => setSelectedScopeId(e.target.value)} className={CLS_SELECT_SM}>
                          <option value="">Any / Entire Phase</option>
                          {formScopes.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.phaseId})</option>)}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Task Instructions / Details</label>
                    <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Add background context, PO details, or deliverables..." className={CLS_INPUT} />
                  </div>

                  {!editingTaskId && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Task Notes (Starts the timestamped notes log on this task)</label>
                      <textarea rows={2} value={initialNoteText} onChange={(e) => setInitialNoteText(e.target.value)} placeholder="Add an initial note, contractor phone number, quote link, or checklist item..." className="w-full px-3 py-2 bg-amber-50/50 border border-amber-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500" />
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-t border-slate-100">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input type="checkbox" checked={sendEmailOnSave} onChange={(e) => setSendEmailOnSave(e.target.checked)} className="w-4 h-4 rounded border-slate-300 text-blue-600" />
                      <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5"><Mail className="w-3.5 h-3.5 text-blue-600" /><span>Send Gmail notification to assignee</span></span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => { setIsFormOpen(false); setEditingTaskId(null); }} className="px-3.5 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
                      <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold cursor-pointer">
                        <Check className="w-3.5 h-3.5" /><span>{editingTaskId ? 'Save Changes' : 'Assign Task'}</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {filteredTasks.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
                  <CheckSquare className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-bold text-slate-700">No tasks in this view</p>
                  <p className="text-xs text-slate-500">Click <strong>Assign Task</strong> above to create a task with notes and assign it to a Zenith team member.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTasks.map((task) => {
                    const due = getDueStatus(task.dueDate, task.status);
                    const notesCount = (task.notes || []).length;
                    const notesOpen = Boolean(expandedNotes[task.id]);
                    const pCls = task.priority === 'Urgent' ? 'bg-rose-100 text-rose-800 border-rose-200' : task.priority === 'High' ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-slate-100 text-slate-700 border-slate-200';
                    const sCls = task.status === 'Completed' ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : task.status === 'In Progress' ? 'bg-blue-100 text-blue-800 border-blue-300' : 'bg-slate-100 text-slate-800 border-slate-300';

                    return (
                      <div key={task.id} className={`bg-white border rounded-2xl p-4 shadow-2xs space-y-3 ${task.status === 'Completed' ? 'border-slate-200 opacity-80' : due === 'overdue' ? 'border-rose-300 ring-1 ring-rose-100' : 'border-slate-200 hover:border-slate-300'}`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <button type="button" onClick={() => handleStatusChange(task.id, task.status === 'To Do' ? 'In Progress' : task.status === 'In Progress' ? 'Completed' : 'To Do')} title="1-click advance task status" className="mt-0.5 shrink-0 cursor-pointer">
                              {task.status === 'Completed' ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : task.status === 'In Progress' ? <Clock className="w-5 h-5 text-blue-600" /> : <Circle className="w-5 h-5 text-slate-400 hover:text-blue-600" />}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h4 className={`text-sm font-extrabold ${task.status === 'Completed' ? 'line-through text-slate-400' : 'text-slate-900'}`}>{task.title}</h4>
                                <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full border ${pCls}`}>{task.priority}</span>
                                {due === 'overdue' && <span className="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-rose-600 text-white">Overdue</span>}
                                {due === 'today' && <span className="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-500 text-white">Due Today</span>}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 mt-1">
                                <span>Assigned to: <strong className="text-slate-800">{task.assigneeName}</strong></span>
                                <span>•</span><span>By: {task.createdByName}</span>
                                {task.dueDate && (
                                  <><span>•</span><span className={`inline-flex items-center gap-1 ${due === 'overdue' ? 'text-rose-600 font-bold' : due === 'today' ? 'text-amber-700 font-bold' : 'text-slate-600 font-semibold'}`}><Calendar className="w-3 h-3" /><span>Due {formatShortDate(task.dueDate)}</span></span></>
                                )}
                              </div>
                            </div>
                          </div>

                          <select value={task.status} onChange={(e) => handleStatusChange(task.id, e.target.value as TaskStatus)} className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer shrink-0 ${sCls}`}>
                            <option value="To Do">To Do</option><option value="In Progress">In Progress</option><option value="Completed">Completed</option>
                          </select>
                        </div>

                        {task.projectName && (
                          <div>
                            <button type="button" onClick={() => { if (task.projectId && onNavigateToProjectScope) { onNavigateToProjectScope(task.projectId, (task.phaseId as PhaseId) || undefined); setIsOpen(false); } }} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg text-[11px] font-bold cursor-pointer">
                              <FolderOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span>{task.projectCode || task.projectName}{task.phaseId ? ` • Pkg ${task.phaseId}` : ''}{task.scopeName ? ` • ${task.scopeName}` : ''}</span>
                              <ArrowRight className="w-3 h-3 text-blue-600 shrink-0" />
                            </button>
                          </div>
                        )}

                        {task.description && (
                          <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 whitespace-pre-line leading-relaxed">{task.description}</div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => setExpandedNotes((prev) => ({ ...prev, [task.id]: !prev[task.id] }))} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${notesOpen || notesCount > 0 ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200' : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'}`}>
                              <MessageSquare className="w-3.5 h-3.5 text-amber-600" />
                              <span>{notesCount > 0 ? `${notesCount} Note${notesCount === 1 ? '' : 's'}` : 'Add Note'}</span>
                            </button>
                            <button type="button" disabled={sendingEmailId === task.id} onClick={async () => { if (await sendTaskEmail(task)) await persistData(tasks.map((t) => (t.id === task.id ? { ...t, emailNotifiedAt: new Date().toISOString() } : t)), customMembers); }} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200 cursor-pointer">
                              <Mail className="w-3 h-3 text-blue-600" />
                              <span>{sendingEmailId === task.id ? 'Sending...' : task.emailNotifiedAt ? 'Email Update' : 'Email Assignee'}</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <button type="button" onClick={() => { setEditingTaskId(task.id); setTitle(task.title); setDescription(task.description || ''); setInitialNoteText(''); setAssigneeEmail(task.assigneeEmail); setPriority(task.priority); setDueDate(task.dueDate || ''); setSelectedProjectId(task.projectId || ''); setSelectedPhaseId(task.phaseId || ''); setSelectedScopeId(task.scopeId || ''); setSendEmailOnSave(false); setIsFormOpen(true); }} className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer" title="Edit task"><Edit3 className="w-3.5 h-3.5" /></button>
                            <button type="button" onClick={async () => { if (window.confirm('Delete this task?')) { await persistData(tasks.filter((t) => t.id !== task.id), customMembers); onNotify?.('Task deleted.'); } }} className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer" title="Delete task"><Trash2 className="w-3.5 h-3.5" /></button>
                          </div>
                        </div>

                        {notesOpen && (
                          <div className="bg-amber-50/40 border border-amber-200/80 rounded-xl p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-extrabold text-amber-900 uppercase tracking-wide">Task Notes &amp; Activity</span>
                              <span className="text-[10px] text-slate-500">Posting as <strong>{activeViewer.name}</strong></span>
                            </div>

                            {(task.notes || []).length > 0 ? (
                              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                {(task.notes || []).map((note) => {
                                  const isEd = editingNote?.taskId === task.id && editingNote?.noteId === note.id;
                                  return (
                                    <div key={note.id} className="bg-white border border-amber-200/70 rounded-lg p-2.5 text-xs space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-bold text-slate-900">{note.authorName}</span>
                                          <span className="text-[10px] text-slate-400">{formatNoteTime(note.timestamp)}</span>
                                        </div>
                                        <div className="flex items-center gap-1">
                                          <button type="button" onClick={() => setEditingNote({ taskId: task.id, noteId: note.id, text: note.text })} className="text-[10px] font-bold text-slate-400 hover:text-blue-600 px-1 cursor-pointer">Edit</button>
                                          <button type="button" onClick={() => handleDeleteNote(task.id, note.id)} className="text-[10px] font-bold text-slate-400 hover:text-rose-600 px-1 cursor-pointer">Delete</button>
                                        </div>
                                      </div>
                                      {isEd ? (
                                        <div className="space-y-1.5 pt-1">
                                          <textarea rows={2} value={editingNote.text} onChange={(e) => setEditingNote({ ...editingNote, text: e.target.value })} className="w-full px-2.5 py-1.5 bg-white border border-blue-300 rounded-md text-xs" />
                                          <div className="flex justify-end gap-1.5">
                                            <button type="button" onClick={() => setEditingNote(null)} className="px-2 py-1 text-[10px] font-bold text-slate-500 cursor-pointer">Cancel</button>
                                            <button type="button" onClick={handleSaveNoteEdit} className="px-2.5 py-1 text-[10px] font-bold bg-blue-600 text-white rounded cursor-pointer">Save</button>
                                          </div>
                                        </div>
                                      ) : (
                                        <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">{note.text}</p>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-500 italic">No notes yet. Add a note below to track updates, contractor calls, or instructions.</p>
                            )}

                            <div className="flex items-end gap-2 pt-1">
                              <textarea
                                rows={2}
                                value={noteDrafts[task.id] || ''}
                                onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))}
                                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleAddNote(task.id); } }}
                                placeholder="Write a note or progress update... (Ctrl+Enter to post)"
                                className="flex-1 px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                              />
                              <button type="button" onClick={() => handleAddNote(task.id)} disabled={!(noteDrafts[task.id] || '').trim()} className="inline-flex items-center gap-1 px-3 py-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white rounded-lg text-xs font-bold cursor-pointer shrink-0">
                                <Send className="w-3 h-3" /><span>Add Note</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
