import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Mail,
  Send,
  ExternalLink,
  Copy,
  FolderOpen,
  Users,
  Search,
  AlertTriangle,
  Eye,
  Code,
  Lock,
  CheckSquare,
  Square,
  UserCheck
} from 'lucide-react';
import { ScopeLineItem, Project, Contact, GoogleUserProfile, PhaseId } from '../types';
import { SenderAndCcSelector } from './SenderAndCcSelector';
import { GoogleAuthButton } from './GoogleAuthButton';
import { DEFAULT_SENDER_PROFILES, SenderProfile, getStoredSenderProfiles } from '../data/senderProfiles';
import { gmailApiService } from '../services/gmailApiService';
import { appsScriptService } from '../services/appsScriptService';
import { googleAuthService } from '../services/googleAuthService';

export type PhaseCorrespondenceMode = 'drawings_awarded' | null;

interface PhaseCorrespondenceModalProps {
  mode: PhaseCorrespondenceMode;
  phaseId: PhaseId;
  phaseName: string;
  phaseCode: string;
  phaseScopes: ScopeLineItem[];
  project: Project | null;
  contacts: Contact[];
  onClose: () => void;
  onOpenSettings?: () => void;
  onNotify?: (message: string) => void;
}

interface ConsolidatedPhaseTrade {
  key: string;
  companyName: string;
  contractorName: string;
  email: string;
  isAwarded: boolean;
  scopeNames: string[];
}

export const PhaseCorrespondenceModal: React.FC<PhaseCorrespondenceModalProps> = ({
  mode,
  phaseId,
  phaseName,
  phaseCode,
  phaseScopes,
  project,
  contacts,
  onClose,
  onOpenSettings,
  onNotify
}) => {
  const isOpen = Boolean(mode === 'drawings_awarded' && project);

  const getDefaultDriveLink = () =>
    project?.driveLink ||
    (project?.code
      ? `https://drive.google.com/drive/folders/plans-and-specs-${project.code.toLowerCase().replace(/[^a-z0-9]/g, '-')}`
      : '');

  const [driveLink, setDriveLink] = useState<string>(getDefaultDriveLink);
  const [includePlanUpdates, setIncludePlanUpdates] = useState<boolean>(true);
  const [planUpdatesText, setPlanUpdatesText] = useState<string>('');
  const [activeViewMode, setActiveViewMode] = useState<'configure' | 'preview_visual' | 'preview_html'>('configure');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [customEmails, setCustomEmails] = useState<Record<string, string>>({});
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [copiedStatus, setCopiedStatus] = useState<'html' | 'text' | 'bcc' | null>(null);
  const [isDispatching, setIsDispatching] = useState<boolean>(false);

  const [currentUser, setCurrentUser] = useState<GoogleUserProfile | null>(() => googleAuthService.getCurrentUser());
  const [hasGoogleToken, setHasGoogleToken] = useState<boolean>(() => googleAuthService.hasActiveToken());
  const [senderProfiles, setSenderProfiles] = useState<SenderProfile[]>(() => getStoredSenderProfiles());
  const [selectedSenderId, setSelectedSenderId] = useState<string>(() => {
    const user = googleAuthService.getCurrentUser();
    if (user?.email) {
      const match = getStoredSenderProfiles().find((p) => p.email.toLowerCase() === user.email.toLowerCase());
      if (match) return match.id;
    }
    return 'shanice';
  });
  const [ccEmails, setCcEmails] = useState<string>('');

  useEffect(() => {
    const handleSync = () => {
      const profiles = getStoredSenderProfiles();
      setSenderProfiles(profiles);
      const user = googleAuthService.getCurrentUser();
      setCurrentUser(user);
      setHasGoogleToken(googleAuthService.hasActiveToken());
      if (user?.email) {
        const match = profiles.find((p) => p.email.toLowerCase() === user.email.toLowerCase());
        if (match) setSelectedSenderId(match.id);
      }
    };
    window.addEventListener('zenith_sender_profiles_updated', handleSync);
    window.addEventListener('zenith_auth_state_changed', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('zenith_sender_profiles_updated', handleSync);
      window.removeEventListener('zenith_auth_state_changed', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const activeSender = useMemo<SenderProfile>(() => {
    return (
      senderProfiles.find((p) => p.id === selectedSenderId) ||
      senderProfiles[0] ||
      DEFAULT_SENDER_PROFILES[0]
    );
  }, [selectedSenderId, senderProfiles]);

  const parsedCcEmails = useMemo(() => {
    return ccEmails
      .split(/[,;]+/)
      .map((e) => e.trim())
      .filter((e) => e.includes("@"));
  }, [ccEmails]);

  const consolidatedTrades = useMemo<ConsolidatedPhaseTrade[]>(() => {
    const map = new Map<string, ConsolidatedPhaseTrade>();

    phaseScopes.forEach((scope) => {
      (scope.trades || []).forEach((trade) => {
        const rawComp = (trade.companyName || trade.contractorName || '').trim();
        if (!rawComp) return;

        const matchedContact = contacts.find(
          (c) =>
            (trade.contactId && c.id === trade.contactId) ||
            c.company.trim().toLowerCase() === rawComp.toLowerCase()
        );

        const resolvedEmail = (
          trade.contactEmail ||
          (trade as any).email ||
          (trade as any).emailAddress ||
          matchedContact?.email ||
          ''
        ).trim();

        const normKey = resolvedEmail
          ? `email:${resolvedEmail.toLowerCase()}`
          : `comp:${rawComp.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

        const tradeIsAwarded =
          Boolean(trade.isAwarded) ||
          Boolean(trade.poSent) ||
          trade.actionStatus === 'PO Approved';

        const existing = map.get(normKey);
        if (existing) {
          if (tradeIsAwarded) existing.isAwarded = true;
          if (!existing.email && resolvedEmail) existing.email = resolvedEmail;
          if (!existing.scopeNames.includes(scope.name)) existing.scopeNames.push(scope.name);
        } else {
          map.set(normKey, {
            key: normKey,
            companyName: rawComp,
            contractorName: (trade.contractorName || matchedContact?.name || rawComp).trim(),
            email: resolvedEmail,
            isAwarded: tradeIsAwarded,
            scopeNames: [scope.name]
          });
        }
      });
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.isAwarded !== b.isAwarded) return a.isAwarded ? -1 : 1;
      return a.companyName.localeCompare(b.companyName);
    });
  }, [phaseScopes, contacts]);

  useEffect(() => {
    if (!isOpen || !project) return;
    setDriveLink(getDefaultDriveLink());
    setIncludePlanUpdates(true);
    setActiveViewMode('configure');
    setSearchQuery('');
    setCopiedStatus(null);
    setSelectedKeys(consolidatedTrades.filter((t) => t.isAwarded).map((t) => t.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode, project?.id, phaseId]);

  const filteredTrades = useMemo(() => {
    if (!searchQuery.trim()) return consolidatedTrades;
    const q = searchQuery.toLowerCase();
    return consolidatedTrades.filter(
      (t) =>
        t.companyName.toLowerCase().includes(q) ||
        t.contractorName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.scopeNames.some((sn) => sn.toLowerCase().includes(q))
    );
  }, [consolidatedTrades, searchQuery]);

  const selectedRecipients = useMemo(() => {
    return selectedKeys
      .map((k) => {
        const item = consolidatedTrades.find((t) => t.key === k);
        if (!item) return null;
        const email = (customEmails[item.key] ?? item.email ?? '').trim();
        return {
          ...item,
          resolvedEmail: email,
          hasEmail: Boolean(email && email.includes("@"))
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [selectedKeys, consolidatedTrades, customEmails]);

  const validEmails = useMemo(() => {
    return Array.from(
      new Set(
        selectedRecipients
          .filter((r) => r.hasEmail)
          .map((r) => r.resolvedEmail)
          .filter((e) => e.toLowerCase() !== 'info@thezenithgroup.ca')
      )
    );
  }, [selectedRecipients]);

  const previewGreeting = 'Hello,';
  const emailSubject = project
    ? `Updated Drawings Package: ${project.name} (${project.code || 'PRJ'}) - ${phaseName}`
    : '';

  const generatedHtml = useMemo(() => {
    if (!project) return '';
    const projectName = project.name || 'Construction Project';
    const projectAbbreviation = project.code || 'PRJ';
    const projectLocation = project.location || 'Calgary, AB';
    const finalDriveLink = driveLink.trim() || '#';
    const cleanUpdates = planUpdatesText.trim();

    const senderHeader = activeSender.name.toUpperCase();
    const senderRoleHtml = activeSender.role ? `${activeSender.role}<br>` : '';
    const senderEmail = activeSender.email;
    const senderWebsite = activeSender.website || 'thezenithgroup.ca';

    const planUpdatesHtml =
      includePlanUpdates && cleanUpdates
        ? `
<h3 style="color: #3f512b;">Plan Updates &amp; Drawing Revisions</h3>
<div style="background-color: #f8fafc; border-left: 4px solid #3f512b; padding: 12px 16px; margin: 12px 0 20px 0; border-radius: 4px; color: #0f172a; font-size: 13px; line-height: 1.6; font-weight: bold;">
  ${cleanUpdates.replace(/\n/g, '<br>')}
</div>`
        : '';

    return `<p>${previewGreeting}</p>

<p>Please find linked below the updated drawings and specifications package for the <strong>${projectName}</strong> project.</p>

<h3 style="color: #3f512b;">Project Overview</h3>
<ul>
  <li><strong>Project Name:</strong> ${projectName} (${projectAbbreviation})</li>
  <li><strong>Location:</strong> ${projectLocation}</li>
  <li><strong>Phase / Package:</strong> ${phaseName} (${phaseCode})</li>
</ul>
${planUpdatesHtml}

<h3 style="color: #3f512b;">Project Documents</h3>
<ul>
  <li>Please click on “View Updated Plans &amp; Specifications” below to view and download the latest project plans, drawings, and specifications so your shop drawings, material orders, and site work align with the current drawings package.</li>
</ul>

<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0;">
  <tr>
    <td>
      <a href="${finalDriveLink}" style="background-color: #374131; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold; font-size: 14px;">
        📁 View Updated Plans &amp; Specifications
      </a>
    </td>
  </tr>
</table>

<h3 style="color: #3f512b;">Questions &amp; Support</h3>
<p>If you have any questions regarding these drawing updates or notice any impact to your awarded scope of work, please reply directly to this email.</p>

<p>Best Regards,</p>
<br>
<strong>${senderHeader}</strong><br>
${senderRoleHtml}e. ${senderEmail}<br>
w. ${senderWebsite}`;
  }, [project, phaseName, phaseCode, driveLink, includePlanUpdates, planUpdatesText, activeSender]);

  const generatedPlainText = useMemo(() => {
    if (!project) return '';
    const projectName = project.name || 'Construction Project';
    const projectAbbreviation = project.code || 'PRJ';
    const projectLocation = project.location || 'Calgary, AB';
    const finalDriveLink = driveLink.trim() || '#';
    const cleanUpdates = planUpdatesText.trim();
    const senderHeader = activeSender.name.toUpperCase();
    const senderRoleText = activeSender.role ? `${activeSender.role}\n` : '';
    const senderEmail = activeSender.email;
    const senderWebsite = activeSender.website || 'thezenithgroup.ca';

    const updatesPlain =
      includePlanUpdates && cleanUpdates
        ? `\nPLAN UPDATES & DRAWING REVISIONS:\n${cleanUpdates}\n`
        : '';

    return `${previewGreeting}

Please find linked below the updated drawings and specifications package for the ${projectName} project.

Project Overview:
- Project Name: ${projectName} (${projectAbbreviation})
- Location: ${projectLocation}
- Phase / Package: ${phaseName} (${phaseCode})
${updatesPlain}
Project Documents:
- Please click the link below to view and download all updated project plans, drawings, and specifications:
  ${finalDriveLink}

Questions & Support:
If you have any questions regarding these drawing updates or notice any impact to your awarded scope of work, please reply directly to this email.

Best Regards,

${senderHeader}
${senderRoleText}e. ${senderEmail}
w. ${senderWebsite}`;
  }, [project, phaseName, phaseCode, driveLink, includePlanUpdates, planUpdatesText, activeSender]);

  if (!isOpen || !project) return null;

  const handleCopy = async (type: 'html' | 'text' | 'bcc') => {
    try {
      if (type === 'html') await navigator.clipboard.writeText(generatedHtml);
      if (type === 'text') await navigator.clipboard.writeText(generatedPlainText);
      if (type === 'bcc') await navigator.clipboard.writeText(validEmails.join('; '));
      setCopiedStatus(type);
      setTimeout(() => setCopiedStatus(null), 2500);
    } catch (e) {
      console.warn('Clipboard copy failed:', e);
    }
  };

  const handleOpenMailClient = () => {
    const bccParam = validEmails.join(',');
    const ccParam = parsedCcEmails.join(',');
    const mailto = `mailto:info@thezenithgroup.ca?bcc=${encodeURIComponent(bccParam)}${
      ccParam ? `&cc=${encodeURIComponent(ccParam)}` : ''
    }&subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(generatedPlainText)}`;
    window.open(mailto, '_blank');
  };

  const handleSendDispatch = async () => {
    if (validEmails.length === 0) {
      onNotify?.('Please select at least one awarded contractor with a valid email address.');
      return;
    }

    setIsDispatching(true);
    try {
      const accessToken = googleAuthService.getAccessToken();
      let result: { success: boolean; dispatchedCount: number; errorMessage?: string };
      let engine = 'Google Gmail API';

      if (accessToken) {
        result = await gmailApiService.dispatchSingleBccBatch({
          accessToken,
          senderName: activeSender.name || currentUser?.name || 'Shanice Morton',
          senderEmail: activeSender.email || currentUser?.email || 'shanice@thezenithgroup.ca',
          to: 'info@thezenithgroup.ca',
          bccRecipients: validEmails,
          subject: emailSubject,
          htmlBody: generatedHtml,
          cc: parsedCcEmails
        });
      } else {
        const endpointUrl = appsScriptService.getEndpointUrl();
        if (!endpointUrl) {
          onNotify?.('Please sign in with your Google Account or configure Apps Script in Settings.');
          onOpenSettings?.();
          setIsDispatching(false);
          return;
        }
        engine = 'Google Apps Script';
        result = await appsScriptService.dispatchSingleBccBatch({
          endpointUrl,
          to: 'info@thezenithgroup.ca',
          bccRecipients: validEmails,
          subject: emailSubject,
          htmlBody: generatedHtml,
          cc: parsedCcEmails
        });
      }

      if (!result.success && result.dispatchedCount === 0) {
        onNotify?.(`Dispatch failed: ${result.errorMessage || 'Check Google Account sign-in.'}`);
        setIsDispatching(false);
        return;
      }

      onNotify?.(`Dispatched Updated Drawings Package via ${engine} to ${validEmails.length} awarded ${phaseCode} contractors (BCC).`);
      onClose();
    } catch (err: any) {
      onNotify?.(`Error sending drawings package: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsDispatching(false);
    }
  };

  const isAnySelected = selectedKeys.length > 0;
  const awardedCount = consolidatedTrades.filter((t) => t.isAwarded).length;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-600 rounded-xl shadow-md">
              <UserCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-extrabold text-sm sm:text-base text-white">
                  Awarded Trades Drawings Package Dispatcher
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-900/60 text-emerald-200 rounded-full border border-emerald-700/80">
                  {project.code} • {phaseCode}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Phase: <strong className="text-white">{phaseName}</strong> &bull; Target Project: <span className="text-slate-300">{project.name}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between px-5 pt-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveViewMode('configure')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'configure'
                  ? 'border-emerald-500 text-emerald-700 bg-white shadow-xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Configure &amp; Select Awarded Trades</span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-emerald-100 text-emerald-800 font-extrabold">
                {selectedKeys.length} Selected
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewMode('preview_visual')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'preview_visual'
                  ? 'border-emerald-500 text-emerald-700 bg-white shadow-xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5 text-blue-600" />
              <span>Live Email Preview</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewMode('preview_html')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'preview_html'
                  ? 'border-emerald-500 text-emerald-700 bg-white shadow-xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Code className="w-3.5 h-3.5 text-purple-600" />
              <span>HTML Source Template</span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2 pb-2">
            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Lock className="w-3 h-3 text-emerald-600" />
              <span>BCC Batch Protection Active</span>
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs flex-1">
          {activeViewMode === 'configure' && (
            <div className="space-y-5">
              {/* Google Gmail Auth Card */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-emerald-600" />
                    <span className="text-xs font-bold text-slate-800">
                      Email Dispatch Engine: Google Gmail API
                    </span>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    hasGoogleToken
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : 'bg-amber-100 text-amber-800 border-amber-200'
                  }`}>
                    {hasGoogleToken ? 'Gmail API Active' : 'Sign-In Required'}
                  </span>
                </div>

                <GoogleAuthButton
                  domain="thezenithgroup.ca"
                  user={currentUser}
                  hasToken={hasGoogleToken}
                  onLoginSuccess={(user) => {
                    setCurrentUser(user);
                    setHasGoogleToken(true);
                    const match = getStoredSenderProfiles().find((p) => p.email.toLowerCase() === user.email.toLowerCase());
                    if (match) setSelectedSenderId(match.id);
                  }}
                  onLogout={() => {
                    setCurrentUser(null);
                    setHasGoogleToken(false);
                  }}
                  variant="modal"
                />
              </div>

              {/* Standard Sender & CC Selector */}
              <SenderAndCcSelector
                selectedSenderId={selectedSenderId}
                onSelectSenderId={setSelectedSenderId}
                ccEmails={ccEmails}
                onChangeCcEmails={setCcEmails}
                accentColor="emerald"
              />

              {/* Project Google Drive Link */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-blue-600" />
                    <span>Updated Drawings Package (Google Drive Link)</span>
                  </label>
                  {driveLink && (
                    <a
                      href={driveLink}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] text-blue-600 font-bold hover:underline inline-flex items-center gap-0.5"
                    >
                      <span>Test</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <input
                  type="url"
                  value={driveLink}
                  onChange={(e) => setDriveLink(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <p className="text-[10px] text-slate-500">
                  Shared folder containing the updated drawings and specifications package for {phaseCode}.
                </p>
              </div>

              {/* Bold & Clear Plan Updates / What Changed Box */}
              <div className="bg-emerald-50/70 border-2 border-emerald-300 rounded-xl p-4 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includePlanUpdates}
                      onChange={(e) => setIncludePlanUpdates(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-xs font-extrabold text-slate-900">
                      Include Plan Updates &amp; Drawing Revisions in Email (Bold &amp; Highlighted)
                    </span>
                  </label>
                  <span className="px-2.5 py-0.5 text-[10px] font-extrabold bg-emerald-200/80 text-emerald-900 rounded-full">
                    Bold Revision Notice
                  </span>
                </div>
                {includePlanUpdates && (
                  <textarea
                    rows={4}
                    value={planUpdatesText}
                    onChange={(e) => setPlanUpdatesText(e.target.value)}
                    placeholder="Note what changed in the plans or what has been updated (e.g., IFC Rev 2 Drawings uploaded — revised cabinetry elevations on ID-2.1, updated electrical fixture schedule, and updated site grading details)..."
                    className="w-full px-3.5 py-2.5 bg-white border border-emerald-300 rounded-lg text-xs font-bold text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                )}
              </div>

              {/* Awarded Contractors Selection */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 text-white p-3.5 rounded-xl">
                  <div className="flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-emerald-400" />
                    <div>
                      <h4 className="font-bold text-xs">Awarded / PO Approved Contractors ({phaseCode})</h4>
                      <p className="text-[10px] text-slate-400">
                        {selectedKeys.length} contractors selected ({validEmails.length} with verified email address)
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedKeys(consolidatedTrades.filter((t) => t.isAwarded).map((t) => t.key))
                      }
                      className="px-2.5 py-1 text-[11px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/80 rounded-lg hover:bg-emerald-900 transition-colors cursor-pointer"
                    >
                      Pre-select Awarded ({awardedCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isAnySelected) {
                          setSelectedKeys([]);
                        } else {
                          setSelectedKeys(filteredTrades.map((t) => t.key));
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors cursor-pointer"
                    >
                      {isAnySelected ? 'Deselect All' : 'Select All Filtered'}
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search phase contractors by company, contact name, scope, or email..."
                    className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800"
                  />
                </div>

                {filteredTrades.length === 0 ? (
                  <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-500">
                    No contractors found in {phaseName}.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                    {filteredTrades.map((item) => {
                      const isChecked = selectedKeys.includes(item.key);
                      const currentEmail = (customEmails[item.key] ?? item.email ?? '').trim();
                      const hasValidEmail = Boolean(currentEmail && currentEmail.includes("@"));

                      return (
                        <div
                          key={item.key}
                          className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                            isChecked ? 'bg-emerald-50/40' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 flex-1 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedKeys((prev) =>
                                  prev.includes(item.key)
                                    ? prev.filter((k) => k !== item.key)
                                    : [...prev, item.key]
                                )
                              }
                              className="mt-0.5 text-emerald-600 focus:outline-none cursor-pointer"
                            >
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-emerald-600" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-xs text-slate-900">{item.companyName}</span>
                                {item.isAwarded && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded">
                                    Awarded / PO
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 truncate">
                                Scopes: {item.scopeNames.join(' • ')}
                              </p>
                            </div>
                          </div>

                          <div className="sm:w-64 shrink-0">
                            {item.email ? (
                              <span className="block text-[11px] font-mono text-slate-700 truncate text-right">
                                {item.email}
                              </span>
                            ) : (
                              <div className="flex items-center gap-1">
                                {!hasValidEmail && (
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                )}
                                <input
                                  type="email"
                                  value={customEmails[item.key] ?? ''}
                                  onChange={(e) =>
                                    setCustomEmails((prev) => ({ ...prev, [item.key]: e.target.value }))
                                  }
                                  placeholder="Enter email address..."
                                  className="w-full px-2.5 py-1 bg-amber-50/60 border border-amber-300 rounded-md text-[11px] font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: LIVE EMAIL PREVIEW (Matches exact spacing & font of TenderInviteModal) */}
          {activeViewMode === 'preview_visual' && (
            <div className="space-y-4">
              <div className="p-4 bg-slate-900 text-white rounded-xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div className="text-xs">
                    <span className="text-slate-400 font-bold">Subject: </span>
                    <span className="font-bold text-white">{emailSubject}</span>
                  </div>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-500/20 text-emerald-300 rounded-full border border-emerald-500/30">
                    Single BCC Batch
                  </span>
                </div>
                <div className="space-y-1.5 text-xs text-slate-300">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-400">From:</span>
                    <span className="text-white font-bold">{activeSender.name}</span>
                    <span className="font-mono text-emerald-400">&lt;{activeSender.email}&gt;</span>
                  </div>
                  {parsedCcEmails.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-400">CC:</span>
                      <span className="font-mono text-blue-300">{parsedCcEmails.join(', ')}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-400">BCC:</span>{' '}
                    {validEmails.length > 0 ? (
                      <span className="font-mono text-[11px] text-emerald-400">
                        {validEmails.slice(0, 3).join(', ')}
                        {validEmails.length > 3 ? ` + ${validEmails.length - 3} more` : ''}
                      </span>
                    ) : (
                      <span className="text-rose-400 font-bold">No valid emails selected</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-6 bg-white border border-slate-200 rounded-xl shadow-xs space-y-4 text-slate-800 leading-relaxed font-sans max-w-3xl mx-auto">
                <p>{previewGreeting}</p>

                <p>
                  Please find linked below the updated drawings and specifications package for the{' '}
                  <strong>{project.name}</strong> project.
                </p>

                <h3 className="font-bold text-sm tracking-tight pt-1" style={{ color: '#3f512b' }}>
                  Project Overview
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    <strong>Project Name:</strong> {project.name} ({project.code})
                  </li>
                  <li>
                    <strong>Location:</strong> {project.location || 'Calgary, AB'}
                  </li>
                  <li>
                    <strong>Phase / Package:</strong> {phaseName} ({phaseCode})
                  </li>
                </ul>

                {includePlanUpdates && planUpdatesText.trim() && (
                  <div className="space-y-1.5 pt-1">
                    <h3 className="font-bold text-sm tracking-tight" style={{ color: '#3f512b' }}>
                      Plan Updates &amp; Drawing Revisions
                    </h3>
                    <div
                      style={{
                        backgroundColor: '#f8fafc',
                        borderLeft: '4px solid #3f512b',
                        padding: '12px 16px',
                        borderRadius: '4px',
                        color: '#0f172a',
                        fontSize: '13px',
                        lineHeight: 1.6,
                        fontWeight: 700,
                        whiteSpace: 'pre-line'
                      }}
                    >
                      {planUpdatesText.trim()}
                    </div>
                  </div>
                )}

                <h3 className="font-bold text-sm tracking-tight pt-1" style={{ color: '#3f512b' }}>
                  Project Documents
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    Please click on “View Updated Plans &amp; Specifications” below to view and download the latest
                    project plans, drawings, and specifications so your shop drawings, material orders, and site work
                    align with the current drawings package.
                  </li>
                </ul>

                <table role="presentation" border={0} cellPadding={0} cellSpacing={0} style={{ margin: '20px 0' }}>
                  <tbody>
                    <tr>
                      <td>
                        <a
                          href={driveLink}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            backgroundColor: '#374131',
                            color: '#ffffff',
                            padding: '12px 20px',
                            textDecoration: 'none',
                            borderRadius: '4px',
                            display: 'inline-block',
                            fontWeight: 'bold',
                            fontSize: '14px'
                          }}
                          className="transition-opacity hover:opacity-90 inline-flex items-center gap-1.5 shadow-xs"
                        >
                          📁 View Updated Plans &amp; Specifications
                        </a>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <h3 className="font-bold text-sm tracking-tight pt-1" style={{ color: '#3f512b' }}>
                  Questions &amp; Support
                </h3>
                <p className="text-xs">
                  If you have any questions regarding these drawing updates or notice any impact to your awarded scope
                  of work, please reply directly to this email.
                </p>

                <div className="pt-2 text-xs">
                  <p>Best Regards,</p>
                  <br />
                  <strong className="tracking-wide uppercase">{activeSender.name}</strong>
                  {activeSender.role && <div className="text-slate-600 font-medium">{activeSender.role}</div>}
                  <div>e. {activeSender.email}</div>
                  <div>w. {activeSender.website || 'thezenithgroup.ca'}</div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: HTML SOURCE */}
          {activeViewMode === 'preview_html' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 text-xs">
                  Raw HTML Email Template (Ready for Direct Mail Dispatches or Webhooks)
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('html')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-bold text-xs cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedStatus === 'html' ? 'Copied HTML!' : 'Copy HTML'}</span>
                </button>
              </div>
              <textarea
                readOnly
                rows={15}
                value={generatedHtml}
                className="w-full p-4 font-mono text-[11px] bg-slate-950 text-emerald-300 rounded-xl border border-slate-800 focus:outline-none select-all"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-100 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy('html')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedStatus === 'html' ? 'Copied HTML!' : 'Copy HTML'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleCopy('text')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedStatus === 'text' ? 'Copied Text!' : 'Copy Text'}</span>
            </button>
            <button
              type="button"
              onClick={handleOpenMailClient}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Mail Client</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isDispatching || validEmails.length === 0}
              onClick={handleSendDispatch}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-sm transition-all ${
                isDispatching || validEmails.length === 0
                  ? 'bg-slate-400 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isDispatching
                  ? 'Dispatching...'
                  : `Send via Gmail API (${validEmails.length} Contractor${validEmails.length === 1 ? '' : 's'})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
