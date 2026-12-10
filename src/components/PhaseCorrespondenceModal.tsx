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
  FileSpreadsheet,
  Lock,
  CheckSquare,
  Square,
  ShieldCheck,
  UserCheck,
  RefreshCw
} from 'lucide-react';
import { ScopeLineItem, Project, Contact, GoogleUserProfile, PhaseId } from '../types';
import { TenderDeadlinePicker } from './TenderDeadlinePicker';
import { DEFAULT_SENDER_PROFILES, SenderProfile, getStoredSenderProfiles } from '../data/senderProfiles';
import { gmailApiService } from '../services/gmailApiService';
import { appsScriptService } from '../services/appsScriptService';
import { googleAuthService } from '../services/googleAuthService';

export type PhaseCorrespondenceMode = 'updated_plans_all' | 'drawings_awarded' | null;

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
  statuses: string[];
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
  const isOpen = Boolean(mode && project);
  const isAwardedOnlyMode = mode === 'drawings_awarded';

  const getDefaultDriveLink = () =>
    project?.driveLink ||
    (project?.code
      ? `https://drive.google.com/drive/folders/plans-and-specs-${project.code.toLowerCase().replace(/[^a-z0-9]/g, '-')}`
      : '');

  const getInitialDeadline = () => {
    const existing = phaseScopes.find((s) => s.tenderDeadline)?.tenderDeadline;
    if (existing) return existing;
    const d = new Date();
    d.setDate(d.getDate() + 5);
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const day = d.getDate();
    const suffix =
      day % 10 === 1 && day !== 11
        ? 'st'
        : day % 10 === 2 && day !== 12
          ? 'nd'
          : day % 10 === 3 && day !== 13
            ? 'rd'
            : 'th';
    return `${months[d.getMonth()]} ${day}${suffix} - 11:00 PM`;
  };

  const [driveLink, setDriveLink] = useState<string>(getDefaultDriveLink);
  const [singleFormLink, setSingleFormLink] = useState<string>('');
  const [formLinkMode, setFormLinkMode] = useState<'per_scope' | 'single'>('per_scope');
  const [scopeFormOverrides, setScopeFormOverrides] = useState<Record<string, string>>({});

  // Editable Plan Updates / What Changed box
  const [includePlanUpdates, setIncludePlanUpdates] = useState<boolean>(true);
  const [planUpdatesText, setPlanUpdatesText] = useState<string>('');

  // Optional Deadline Callout (enabled by default for Updated Plans + Submission Form; off for Awarded Drawings)
  const [includeDeadline, setIncludeDeadline] = useState<boolean>(!isAwardedOnlyMode);
  const [tenderDeadline, setTenderDeadline] = useState<string>(getInitialDeadline);

  // View & Recipient Filtering
  const [activeViewMode, setActiveViewMode] = useState<'configure' | 'preview_visual' | 'preview_html'>('configure');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [customEmails, setCustomEmails] = useState<Record<string, string>>({});
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [copiedStatus, setCopiedStatus] = useState<'html' | 'text' | 'bcc' | null>(null);
  const [isDispatching, setIsDispatching] = useState<boolean>(false);

  // Sender & Google Auth State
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
  const [ccEmails, setCcEmails] = useState<string>('info@thezenithgroup.ca');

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
      .filter((e) => e.includes('@'));
  }, [ccEmails]);

  // Consolidate trades across all scopes in this phase (deduplicated by normalized company / email)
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
          if (trade.actionStatus && !existing.statuses.includes(trade.actionStatus)) {
            existing.statuses.push(trade.actionStatus);
          }
        } else {
          map.set(normKey, {
            key: normKey,
            companyName: rawComp,
            contractorName: (trade.contractorName || matchedContact?.name || rawComp).trim(),
            email: resolvedEmail,
            isAwarded: tradeIsAwarded,
            scopeNames: [scope.name],
            statuses: trade.actionStatus ? [trade.actionStatus] : []
          });
        }
      });
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.isAwarded !== b.isAwarded) return a.isAwarded ? -1 : 1;
      return a.companyName.localeCompare(b.companyName);
    });
  }, [phaseScopes, contacts]);

  // Reset modal defaults whenever opened or mode/phase changes
  useEffect(() => {
    if (!isOpen || !project) return;
    setDriveLink(getDefaultDriveLink());
    setTenderDeadline(getInitialDeadline());
    setIncludePlanUpdates(true);
    setIncludeDeadline(mode === 'updated_plans_all');
    setActiveViewMode('configure');
    setSearchQuery('');
    setCopiedStatus(null);

    const initialFormMap: Record<string, string> = {};
    let configuredCount = 0;
    let firstUrl = '';
    phaseScopes.forEach((s) => {
      const url = (s.googleFormUrl || '').trim();
      initialFormMap[s.id] = url;
      if (url && !url.includes('tender-submit-')) {
        configuredCount++;
        if (!firstUrl) firstUrl = url;
      }
    });
    setScopeFormOverrides(initialFormMap);
    setSingleFormLink(firstUrl);
    setFormLinkMode(configuredCount > 1 ? 'per_scope' : configuredCount === 1 ? 'single' : 'per_scope');

    const defaultSelected = consolidatedTrades
      .filter((t) => (mode === 'drawings_awarded' ? t.isAwarded : true))
      .map((t) => t.key);
    setSelectedKeys(defaultSelected);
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

  const activeScopeForms = useMemo(() => {
    return phaseScopes
      .map((s) => ({
        scopeId: s.id,
        scopeName: s.name,
        url: (scopeFormOverrides[s.id] ?? s.googleFormUrl ?? '').trim()
      }))
      .filter((item) => Boolean(item.url));
  }, [phaseScopes, scopeFormOverrides]);

  const selectedRecipients = useMemo(() => {
    return selectedKeys
      .map((k) => {
        const item = consolidatedTrades.find((t) => t.key === k);
        if (!item) return null;
        const email = (customEmails[item.key] ?? item.email ?? '').trim();
        return {
          ...item,
          resolvedEmail: email,
          hasEmail: Boolean(email && email.includes('@'))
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

  const emailSubject = useMemo(() => {
    if (!project) return '';
    const code = project.code || 'PRJ';
    return isAwardedOnlyMode
      ? `Updated Drawings Package: ${project.name} (${code}) - ${phaseName}`
      : `Updated Plans & Submission Form: ${project.name} (${code}) - ${phaseName}`;
  }, [project, isAwardedOnlyMode, phaseName]);

  const generatedHtml = useMemo(() => {
    if (!project) return '';
    const projectName = project.name || 'Construction Project';
    const projectCode = project.code || 'PRJ';
    const projectLocation = project.location || 'Calgary, AB';
    const finalDriveLink = driveLink.trim() || '#';
    const finalSingleForm = singleFormLink.trim() || '#';
    const cleanUpdates = planUpdatesText.trim();

    const senderHeader = activeSender.name.toUpperCase();
    const senderRoleHtml = activeSender.role ? `${activeSender.role}<br>` : '';
    const senderEmail = activeSender.email;
    const senderWebsite = activeSender.website || 'thezenithgroup.ca';

    const updatesHtml =
      includePlanUpdates && cleanUpdates
        ? `
<h3 style="color: #3f512b;">Summary of Plan Updates &amp; Revisions</h3>
<div style="background-color: #f8fafc; border-left: 4px solid #374131; padding: 12px 16px; margin: 12px 0 20px 0; border-radius: 4px; color: #1e293b; font-size: 13px; line-height: 1.6;">
  ${cleanUpdates.replace(/\n/g, '<br>')}
</div>`
        : '';

    const deadlineHtml =
      !isAwardedOnlyMode && includeDeadline && tenderDeadline.trim()
        ? `
<div style="background-color: #fef2f2; border-left: 4px solid #dc2626; padding: 12px 16px; margin: 20px 0; border-radius: 4px;">
  <p style="color: #991b1b; font-weight: bold; margin: 0; font-size: 14px;">
    ⚠️ Submission Deadline: ${tenderDeadline}
  </p>
  <p style="color: #7f1d1d; margin: 4px 0 0 0; font-size: 13px;">
    Please ensure any new or revised estimates reflecting the updated drawings are submitted prior to this deadline.
  </p>
</div>`
        : '';

    if (isAwardedOnlyMode) {
      return `<p>Hello,</p>

<p>Please find linked below the updated drawings and specifications package for <strong>${projectName}</strong> (<strong>${phaseName}</strong>).</p>

<h3 style="color: #3f512b;">Project Overview</h3>
<ul>
  <li><strong>Project Name:</strong> ${projectName} (${projectCode})</li>
  <li><strong>Location:</strong> ${projectLocation}</li>
  <li><strong>Phase / Package:</strong> ${phaseName} (${phaseCode})</li>
</ul>
${updatesHtml}

<p>Please review the updated drawings package below to ensure all shop drawings, material orders, and site execution align with the latest plans:</p>

<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0;">
  <tr>
    <td>
      <a href="${finalDriveLink}" style="background-color: #374131; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold; font-size: 14px;">
        📁 View Updated Drawings &amp; Specifications
      </a>
    </td>
  </tr>
</table>

<p>If you have any questions or notice any impact to your awarded scope of work, please reply directly to this email.</p>

<p>Best Regards,</p>
<br>
<strong>${senderHeader}</strong><br>
${senderRoleHtml}e. ${senderEmail}<br>
w. ${senderWebsite}`;
    }

    const scopeFormsHtml =
      formLinkMode === 'per_scope' && activeScopeForms.length > 0
        ? `
<h3 style="color: #3f512b;">Estimate Submission Forms (${phaseCode})</h3>
<p style="font-size: 13px; color: #334155; margin-bottom: 10px;">Select your trade scope below to submit your estimate or revised quote:</p>
<ul>
${activeScopeForms
  .map(
    (sf) =>
      `  <li style="margin-bottom: 6px;"><strong>${sf.scopeName}:</strong> <a href="${sf.url}" style="color: #3f512b; font-weight: bold; text-decoration: underline;">Submit Estimate Form &rarr;</a></li>`
  )
  .join('\n')}
</ul>`
        : '';

    const secondButtonHtml =
      formLinkMode === 'single' && singleFormLink.trim()
        ? `
    <td style="padding-left: 16px;">
      <a href="${finalSingleForm}" style="background-color: #374131; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold; font-size: 14px;">
        📝 Submit Estimate
      </a>
    </td>`
        : '';

    return `<p>Hello,</p>

<p>Please be advised that the project plans and drawings package for <strong>${projectName}</strong> (<strong>${phaseName}</strong>) have been updated. Please review the updated drawings package and submit your estimate using the submission form linked below.</p>

<h3 style="color: #3f512b;">Project Overview</h3>
<ul>
  <li><strong>Project Name:</strong> ${projectName} (${projectCode})</li>
  <li><strong>Location:</strong> ${projectLocation}</li>
  <li><strong>Phase / Package:</strong> ${phaseName} (${phaseCode})</li>
</ul>
${updatesHtml}
${deadlineHtml}

<h3 style="color: #3f512b;">Updated Drawings &amp; Submission Form</h3>
<ul>
  <li>Click <strong>“View Updated Plans &amp; Specifications”</strong> below to access and download the revised drawings package.</li>
  <li>Use the <strong>Estimate Submission Form</strong> link below to submit your quote based on the updated plans.</li>
</ul>

<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0;">
  <tr>
    <td>
      <a href="${finalDriveLink}" style="background-color: #374131; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold; font-size: 14px;">
        📁 View Updated Plans &amp; Specifications
      </a>
    </td>${secondButtonHtml}
  </tr>
</table>
${scopeFormsHtml}

<p>If you have any questions regarding the plan revisions or need any clarification, please reply directly to this email.</p>

<p>Best Regards,</p>
<br>
<strong>${senderHeader}</strong><br>
${senderRoleHtml}e. ${senderEmail}<br>
w. ${senderWebsite}`;
  }, [
    project,
    isAwardedOnlyMode,
    phaseName,
    phaseCode,
    driveLink,
    singleFormLink,
    formLinkMode,
    activeScopeForms,
    includePlanUpdates,
    planUpdatesText,
    includeDeadline,
    tenderDeadline,
    activeSender
  ]);

  const generatedPlainText = useMemo(() => {
    if (!project) return '';
    const projectName = project.name || 'Construction Project';
    const projectCode = project.code || 'PRJ';
    const projectLocation = project.location || 'Calgary, AB';
    const finalDriveLink = driveLink.trim() || '#';
    const cleanUpdates = planUpdatesText.trim();
    const senderHeader = activeSender.name.toUpperCase();
    const senderRoleText = activeSender.role ? `${activeSender.role}\n` : '';

    const updatesPlain =
      includePlanUpdates && cleanUpdates
        ? `\nSummary of Plan Updates & Revisions:\n${cleanUpdates}\n`
        : '';

    if (isAwardedOnlyMode) {
      return `Hello,

Please find linked below the updated drawings and specifications package for ${projectName} (${phaseName}).

Project Overview:
- Project Name: ${projectName} (${projectCode})
- Location: ${projectLocation}
- Phase / Package: ${phaseName} (${phaseCode})
${updatesPlain}
View Updated Drawings & Specifications:
${finalDriveLink}

If you have any questions or notice any impact to your awarded scope of work, please reply directly to this email.

Best Regards,

${senderHeader}
${senderRoleText}e. ${activeSender.email}
w. ${activeSender.website || 'thezenithgroup.ca'}`;
    }

    const deadlinePlain =
      includeDeadline && tenderDeadline.trim()
        ? `\n--------------------------------------------------\nSUBMISSION DEADLINE: ${tenderDeadline}\n--------------------------------------------------\n`
        : '';

    const formsPlain =
      formLinkMode === 'per_scope' && activeScopeForms.length > 0
        ? `\nEstimate Submission Forms (${phaseCode}):\n` +
          activeScopeForms.map((sf) => `- ${sf.scopeName}: ${sf.url}`).join('\n') +
          '\n'
        : singleFormLink.trim()
          ? `\nSubmit Estimate:\n${singleFormLink.trim()}\n`
          : '';

    return `Hello,

Please be advised that the project plans and drawings package for ${projectName} (${phaseName}) have been updated.

Project Overview:
- Project Name: ${projectName} (${projectCode})
- Location: ${projectLocation}
- Phase / Package: ${phaseName} (${phaseCode})
${updatesPlain}${deadlinePlain}
View Updated Plans & Specifications:
${finalDriveLink}
${formsPlain}
If you have any questions regarding the plan revisions, please reply directly to this email.

Best Regards,

${senderHeader}
${senderRoleText}e. ${activeSender.email}
w. ${activeSender.website || 'thezenithgroup.ca'}`;
  }, [
    project,
    isAwardedOnlyMode,
    phaseName,
    phaseCode,
    driveLink,
    singleFormLink,
    formLinkMode,
    activeScopeForms,
    includePlanUpdates,
    planUpdatesText,
    includeDeadline,
    tenderDeadline,
    activeSender
  ]);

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

  const handleGoogleReauth = async () => {
    const res = await googleAuthService.signInWithGoogle();
    if (res) {
      setCurrentUser(res.user);
      setHasGoogleToken(true);
    }
  };

  const handleSendDispatch = async () => {
    if (validEmails.length === 0) {
      onNotify?.('Please select at least one trade with a valid email address.');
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
          onNotify?.('Please sign in with your @thezenithgroup.ca Google Account or configure Apps Script in Settings.');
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

      onNotify?.(
        `Dispatched ${isAwardedOnlyMode ? 'Updated Drawings Package' : 'Updated Plans & Submission Form'} via ${engine} to ${validEmails.length} ${phaseCode} contractors (BCC).`
      );
      onClose();
    } catch (err: any) {
      onNotify?.(`Error sending phase correspondence: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsDispatching(false);
    }
  };

  const isAnySelected = selectedKeys.length > 0;
  const awardedCount = consolidatedTrades.filter((t) => t.isAwarded).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                isAwardedOnlyMode
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                  : 'bg-blue-500/20 border-blue-400/40 text-blue-300'
              }`}
            >
              {isAwardedOnlyMode ? <UserCheck className="w-5 h-5" /> : <Mail className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">
                  {isAwardedOnlyMode
                    ? 'Send Drawings Package to Awarded Trades'
                    : 'Send Updated Plans & Submission Form (Phase-Wide)'}
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-blue-500/20 text-blue-300 border border-blue-400/30">
                  {project.code} • {phaseCode}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Phase: <strong className="text-white">{phaseName}</strong> • Project: {project.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveViewMode('configure')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'configure'
                  ? 'border-blue-600 text-blue-700 bg-white shadow-xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Configure &amp; Select Trades</span>
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-blue-100 text-blue-800 font-extrabold">
                {selectedKeys.length} Selected
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewMode('preview_visual')}
              className={`px-3.5 py-2 text-xs font-bold rounded-t-lg transition-all border-b-2 cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'preview_visual'
                  ? 'border-blue-600 text-blue-700 bg-white shadow-xs'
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
                  ? 'border-blue-600 text-blue-700 bg-white shadow-xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Code className="w-3.5 h-3.5 text-purple-600" />
              <span>HTML Source Template</span>
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 pb-2 text-[11px] font-semibold text-slate-500">
            <Lock className="w-3 h-3 text-emerald-600" />
            <span>BCC Batch Protection Active</span>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {activeViewMode === 'configure' && (
            <>
              {/* Sender, CC & OAuth Status Bar */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="md:col-span-5 space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 block">Send From Estimator Profile</label>
                  <select
                    value={selectedSenderId}
                    onChange={(e) => setSelectedSenderId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {senderProfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-5 space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 block">CC Recipients (Comma-separated)</label>
                  <input
                    type="text"
                    value={ccEmails}
                    onChange={(e) => setCcEmails(e.target.value)}
                    placeholder="info@thezenithgroup.ca"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="md:col-span-2 flex items-end">
                  {hasGoogleToken ? (
                    <div className="w-full px-2.5 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] font-bold text-emerald-700 flex items-center justify-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>Gmail Ready</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGoogleReauth}
                      className="w-full px-2.5 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg text-[11px] font-bold text-amber-800 flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span>Sign In</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Editable "What Changed in the Plans / What's Updated" Box */}
              <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includePlanUpdates}
                      onChange={(e) => setIncludePlanUpdates(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs font-extrabold text-slate-900">
                      Include Summary of Plan Changes / What&apos;s Been Updated
                    </span>
                  </label>
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-100 text-blue-800 rounded-full">
                    Editable Revision Notes
                  </span>
                </div>
                {includePlanUpdates && (
                  <textarea
                    rows={4}
                    value={planUpdatesText}
                    onChange={(e) => setPlanUpdatesText(e.target.value)}
                    placeholder="Type what changed in the plans or what has been updated (e.g., Issued for Construction / Addendum #2 drawings uploaded — updated window schedule on A3.1, revised millwork elevations on ID-2.0, and updated mechanical layout)..."
                    className="w-full px-3 py-2.5 bg-white border border-blue-300 rounded-lg text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}
              </div>

              {/* Links & Optional Deadline Configuration */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Updated Drawings Google Drive Link */}
                <div className={isAwardedOnlyMode ? 'lg:col-span-12' : 'lg:col-span-6'}>
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 h-full">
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
                          <span>Test Link</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <input
                      type="url"
                      value={driveLink}
                      onChange={(e) => setDriveLink(e.target.value)}
                      placeholder="https://drive.google.com/drive/folders/..."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-[10px] text-slate-500">
                      Shared folder containing the updated drawings and specifications package for {phaseCode}.
                    </p>
                  </div>
                </div>

                {/* Submission Form Configuration (Only for Updated Plans + Submission Form mode) */}
                {!isAwardedOnlyMode && (
                  <div className="lg:col-span-6">
                    <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5 h-full">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                          <span>Estimate Submission Form</span>
                        </label>
                        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[10px] font-bold">
                          <button
                            type="button"
                            onClick={() => setFormLinkMode('per_scope')}
                            className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                              formLinkMode === 'per_scope' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Scope Forms ({activeScopeForms.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormLinkMode('single')}
                            className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                              formLinkMode === 'single' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Single Form Link
                          </button>
                        </div>
                      </div>

                      {formLinkMode === 'single' ? (
                        <div className="space-y-1.5">
                          <input
                            type="url"
                            value={singleFormLink}
                            onChange={(e) => setSingleFormLink(e.target.value)}
                            placeholder="https://docs.google.com/forms/d/e/.../viewform"
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                          <p className="text-[10px] text-slate-500">
                            Adds a single &ldquo;Submit Estimate&rdquo; button beside the Drawings Package button.
                          </p>
                        </div>
                      ) : (
                        <div className="max-h-28 overflow-y-auto space-y-1.5 pr-1">
                          {phaseScopes.map((s) => (
                            <div key={s.id} className="flex items-center gap-2">
                              <span className="text-[10px] font-semibold text-slate-700 w-36 truncate shrink-0" title={s.name}>
                                {s.name}
                              </span>
                              <input
                                type="url"
                                value={scopeFormOverrides[s.id] ?? ''}
                                onChange={(e) =>
                                  setScopeFormOverrides((prev) => ({ ...prev, [s.id]: e.target.value }))
                                }
                                placeholder="Paste scope Google Form URL (optional)..."
                                className="flex-1 px-2 py-1 bg-white border border-slate-300 rounded text-[11px] font-mono text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Submission Deadline Toggle for Updated Plans & Submission Form mode */}
              {!isAwardedOnlyMode && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeDeadline}
                      onChange={(e) => setIncludeDeadline(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs font-bold text-slate-800">
                      Include Submission Deadline Banner in Email
                    </span>
                  </label>
                  {includeDeadline && (
                    <TenderDeadlinePicker
                      value={tenderDeadline}
                      onChange={setTenderDeadline}
                      accentColor="blue"
                      initialDaysOffset={5}
                    />
                  )}
                </div>
              )}

              {/* Trade Selection List */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 text-white p-3.5 rounded-xl">
                  <div className="flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-emerald-400" />
                    <div>
                      <h4 className="font-bold text-xs">
                        {isAwardedOnlyMode
                          ? `Awarded / PO Approved Contractors in ${phaseCode}`
                          : `All Phase Contractors Across ${phaseScopes.length} Scopes (${phaseCode})`}
                      </h4>
                      <p className="text-[10px] text-slate-400">
                        {selectedKeys.length} selected ({validEmails.length} unique verified email{validEmails.length === 1 ? '' : 's'})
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
                      Select Awarded Only ({awardedCount})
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
                      {isAnySelected ? 'Deselect All' : 'Select All Phase Trades'}
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter phase contractors by company, contact, scope, or email..."
                    className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800"
                  />
                </div>

                {filteredTrades.length === 0 ? (
                  <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-500">
                    No contractors found in {phaseName}. Add trades to scopes in this phase first.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                    {filteredTrades.map((item) => {
                      const isChecked = selectedKeys.includes(item.key);
                      const currentEmail = (customEmails[item.key] ?? item.email ?? '').trim();
                      const hasValidEmail = Boolean(currentEmail && currentEmail.includes('@'));

                      return (
                        <div
                          key={item.key}
                          className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                            isChecked ? 'bg-blue-50/40' : 'hover:bg-slate-50'
                          }`}
                        >
                          <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedKeys((prev) =>
                                  prev.includes(item.key)
                                    ? prev.filter((k) => k !== item.key)
                                    : [...prev, item.key]
                                )
                              }
                              className="mt-0.5 text-blue-600 focus:outline-none cursor-pointer"
                            >
                              {isChecked ? (
                                <CheckSquare className="w-4 h-4 text-blue-600" />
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
                          </label>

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
                                  className="w-full px-2.5 py-1 bg-amber-50/60 border border-amber-300 rounded-md text-[11px] font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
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
            </>
          )}

          {/* TAB 2: LIVE VISUAL EMAIL PREVIEW */}
          {activeViewMode === 'preview_visual' && (
            <div className="space-y-4">
              <div className="bg-slate-900 text-white p-4 rounded-xl space-y-1.5 text-xs">
                <div>
                  <span className="text-slate-400 font-bold">Subject: </span>
                  <span className="font-bold text-white">{emailSubject}</span>
                </div>
                <div>
                  <span className="text-slate-400 font-bold">From: </span>
                  <span>{activeSender.name} &lt;{activeSender.email}&gt;</span>
                </div>
                {parsedCcEmails.length > 0 && (
                  <div>
                    <span className="text-slate-400 font-bold">CC: </span>
                    <span className="font-mono text-blue-300">{parsedCcEmails.join(', ')}</span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400 font-bold">BCC ({validEmails.length}): </span>
                  <span className="font-mono text-emerald-400">
                    {validEmails.length > 0 ? validEmails.join(', ') : 'No valid recipient emails selected'}
                  </span>
                </div>
              </div>

              <div
                className="p-6 bg-white border border-slate-200 rounded-xl shadow-xs text-sm text-slate-800 leading-relaxed max-w-3xl mx-auto"
                dangerouslySetInnerHTML={{ __html: generatedHtml }}
              />
            </div>
          )}

          {/* TAB 3: HTML SOURCE */}
          {activeViewMode === 'preview_html' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 text-xs">Raw HTML Email Source</span>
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
                className="w-full p-4 font-mono text-[11px] bg-slate-950 text-emerald-300 rounded-xl border border-slate-800 focus:outline-none"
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
              onClick={() => handleCopy('bcc')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedStatus === 'bcc' ? 'Copied BCC!' : 'Copy BCC'}</span>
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
                  : isAwardedOnlyMode
                    ? 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
                    : 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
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
