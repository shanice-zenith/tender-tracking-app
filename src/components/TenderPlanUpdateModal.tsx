import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  FileText,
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
  Mail
} from 'lucide-react';
import { ScopeLineItem, Project, Contact, GoogleUserProfile } from '../types';
import { SenderAndCcSelector } from './SenderAndCcSelector';
import { TenderDeadlinePicker } from './TenderDeadlinePicker';
import { GoogleAuthButton } from './GoogleAuthButton';
import { DEFAULT_SENDER_PROFILES, SenderProfile, getStoredSenderProfiles } from '../data/senderProfiles';
import { gmailApiService } from '../services/gmailApiService';
import { appsScriptService } from '../services/appsScriptService';
import { googleAuthService } from '../services/googleAuthService';
import { deduplicateContactsList } from '../utils/contactMatcher';

interface TenderPlanUpdateModalProps {
  isOpen: boolean;
  scope: ScopeLineItem | null;
  project: Project | null;
  contacts: Contact[];
  onClose: () => void;
  onOpenSettings?: () => void;
  onNotify?: (message: string) => void;
}

interface UnifiedScopeRecipient {
  key: string;
  companyName: string;
  contractorName: string;
  email: string;
  categoryLabel: string;
  isOnScope: boolean;
  actionStatus?: string;
}

export const TenderPlanUpdateModal: React.FC<TenderPlanUpdateModalProps> = ({
  isOpen,
  scope,
  project,
  contacts,
  onClose,
  onOpenSettings,
  onNotify
}) => {
  const getDefaultDriveLink = () =>
    project?.driveLink ||
    (project?.code
      ? `https://drive.google.com/drive/folders/plans-and-specs-${project.code.toLowerCase().replace(/[^a-z0-9]/g, '-')}`
      : '');

  const getDefaultFormLink = () =>
    scope?.googleFormUrl ||
    (scope?.id ? `https://docs.google.com/forms/d/e/tender-submit-${scope.id}/viewform` : '');

  const getInitialDeadline = () => {
    if (scope?.tenderDeadline) return scope.tenderDeadline;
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
  const [formLink, setFormLink] = useState<string>(getDefaultFormLink);
  const [tenderDeadline, setTenderDeadline] = useState<string>(getInitialDeadline);

  const [includePlanUpdates, setIncludePlanUpdates] = useState<boolean>(true);
  const [planUpdatesText, setPlanUpdatesText] = useState<string>('');

  const isArkhamProject = Boolean(
    project?.name?.toLowerCase().includes('arkham') ||
    project?.location?.toLowerCase().includes('2811 centre') || project?.name?.toLowerCase().includes('sofa land') || project?.location?.toLowerCase().includes('railway')
  );
  const [includeDetailedScope, setIncludeDetailedScope] = useState<boolean>(isArkhamProject);
  const [detailedScopeText, setDetailedScopeText] = useState<string>(scope?.description || '');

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

  const allRecipients = useMemo<UnifiedScopeRecipient[]>(() => {
    const map = new Map<string, UnifiedScopeRecipient>();
    const uniqueDir = deduplicateContactsList(contacts).uniqueContacts;

    (scope?.trades || []).forEach((trade) => {
      const rawComp = (trade.companyName || trade.contractorName || '').trim();
      if (!rawComp) return;
      const matchedContact = uniqueDir.find(
        (c) =>
          (trade.contactId && c.id === trade.contactId) ||
          c.company.trim().toLowerCase() === rawComp.toLowerCase()
      );
      const email = (
        trade.contactEmail ||
        (trade as any).email ||
        (trade as any).emailAddress ||
        matchedContact?.email ||
        ''
      ).trim();

      const normKey = email
        ? `email:${email.toLowerCase()}`
        : `comp:${rawComp.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

      map.set(normKey, {
        key: normKey,
        companyName: rawComp,
        contractorName: (trade.contractorName || matchedContact?.name || rawComp).trim(),
        email,
        categoryLabel: trade.category || scope?.name || '',
        isOnScope: true,
        actionStatus: trade.actionStatus
      });
    });

    uniqueDir.forEach((c) => {
      const rawComp = (c.company || c.name || '').trim();
      if (!rawComp) return;
      const email = (c.email || '').trim();
      const normKey = email
        ? `email:${email.toLowerCase()}`
        : `comp:${rawComp.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

      if (!map.has(normKey)) {
        map.set(normKey, {
          key: normKey,
          companyName: rawComp,
          contractorName: (c.name || rawComp).trim(),
          email,
          categoryLabel: (c.categories && c.categories.length > 0 ? c.categories.join(', ') : c.category) || '',
          isOnScope: false
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.isOnScope !== b.isOnScope) return a.isOnScope ? -1 : 1;
      return a.companyName.localeCompare(b.companyName);
    });
  }, [scope, contacts]);

  useEffect(() => {
    if (!isOpen || !project || !scope) return;
    setDriveLink(getDefaultDriveLink());
    setFormLink(getDefaultFormLink());
    setTenderDeadline(getInitialDeadline());
    setIncludePlanUpdates(true);
    const arkhamMatch = Boolean(
      project.name?.toLowerCase().includes('arkham') ||
      project.location?.toLowerCase().includes('2811 centre') || project?.name?.toLowerCase().includes('sofa land') || project?.location?.toLowerCase().includes('railway')
    );
    setIncludeDetailedScope(arkhamMatch);
    setDetailedScopeText(scope.description || '');
    setActiveViewMode('configure');
    setSearchQuery('');
    setCopiedStatus(null);
    setSelectedKeys(allRecipients.filter((r) => r.isOnScope).map((r) => r.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, project?.id, scope?.id]);

  const filteredRecipients = useMemo(() => {
    if (!searchQuery.trim()) return allRecipients;
    const q = searchQuery.toLowerCase();
    return allRecipients.filter(
      (r) =>
        r.companyName.toLowerCase().includes(q) ||
        r.contractorName.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.categoryLabel.toLowerCase().includes(q)
    );
  }, [allRecipients, searchQuery]);

  const selectedRecipientList = useMemo(() => {
    return selectedKeys
      .map((k) => {
        const item = allRecipients.find((r) => r.key === k);
        if (!item) return null;
        const email = (customEmails[item.key] ?? item.email ?? '').trim();
        return {
          ...item,
          resolvedEmail: email,
          hasEmail: Boolean(email && email.includes("@"))
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [selectedKeys, allRecipients, customEmails]);

  const validEmails = useMemo(() => {
    return Array.from(
      new Set(
        selectedRecipientList
          .filter((r) => r.hasEmail)
          .map((r) => r.resolvedEmail)
          .filter((e) => e.toLowerCase() !== 'info@thezenithgroup.ca')
      )
    );
  }, [selectedRecipientList]);

  const previewGreeting = 'Hello,';
  const emailSubject =
    project && scope ? `Updated Plans & Estimate Submission: ${project.name} - ${scope.name}` : '';

  const generatedHtml = useMemo(() => {
    if (!project || !scope) return '';
    const projectName = project.name || 'Construction Project';
    const projectAbbreviation = project.code || 'PRJ';
    const projectLocation = project.location || 'Calgary, AB';
    const scopeName = scope.name;
    const finalDeadline = tenderDeadline || 'TBD';
    const finalDriveLink = driveLink.trim() || '#';
    const finalFormLink = formLink.trim() || '#';

    const senderHeader = activeSender.name.toUpperCase();
    const senderRoleHtml = activeSender.role ? `${activeSender.role}<br>` : '';
    const senderEmail = activeSender.email;
    const senderWebsite = activeSender.website || 'thezenithgroup.ca';

    const cleanPlanUpdates = planUpdatesText.trim();
    const planUpdatesHtml =
      includePlanUpdates && cleanPlanUpdates
        ? `
<h3 style="color: #3f512b;">Plan Updates &amp; Drawing Revisions</h3>
<div style="background-color: #f8fafc; border-left: 4px solid #3f512b; padding: 12px 16px; margin: 12px 0 20px 0; border-radius: 4px; color: #0f172a; font-size: 13px; line-height: 1.6; font-weight: bold;">
  ${cleanPlanUpdates.replace(/\n/g, '<br>')}
</div>`
        : '';

    const cleanDetailedScope = detailedScopeText.trim();
    const detailedScopeHtml =
      includeDetailedScope && cleanDetailedScope
        ? `
<h3 style="color: #3f512b;">Detailed Scope of Work</h3>
<div style="background-color: #f8fafc; border-left: 4px solid #374131; padding: 12px 16px; margin: 12px 0 20px 0; border-radius: 4px; color: #1e293b; font-size: 13px; line-height: 1.6;">
  ${cleanDetailedScope.replace(/\n/g, '<br>')}
</div>`
        : '';

    return `<p>${previewGreeting}</p>

<p>Please be advised that the project plans and drawings package for <strong>${projectName}</strong> have been updated for the <strong>${scopeName}</strong> scope of work.</p>

<h3 style="color: #3f512b;">Project Overview &amp; Deadline</h3>
<ul>
  <li><strong>Project Name:</strong> ${projectName} (${projectAbbreviation})</li>
  <li><strong>Location:</strong> ${projectLocation}</li>
  <li><strong>Scope of Work:</strong> ${scopeName}</li>
</ul>
${planUpdatesHtml}${detailedScopeHtml}

<!-- Deadline Callout Box -->
<div style="background-color: #fef2f2; border-left: 4px solid #dc2626; padding: 12px 16px; margin: 20px 0; border-radius: 4px;">
  <p style="color: #991b1b; font-weight: bold; margin: 0; font-size: 14px;">
    ⚠️ Submission Deadline: ${finalDeadline}
  </p>
  <p style="color: #7f1d1d; margin: 4px 0 0 0; font-size: 13px;">
    Please note: To maintain a fair procurement process, <strong>no quotes or proposals will be accepted past this deadline</strong> under any circumstances.
  </p>
</div>

<h3 style="color: #3f512b;">Project Documents &amp; Submission Form</h3>
<ul>
  <li>Please click on “View Updated Plans &amp; Specifications” to view and download all updated project plans, drawings, and specifications available in the project folder linked below.</li>
  <li>To submit your quote or revised estimate, please click on “Submit Estimate”. This link takes you to our estimate submission form, please review the instructions prior to submitting your quote.</li>
</ul>

<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0;">
  <tr>
    <td style="padding-right: 16px;">
      <a href="${finalDriveLink}" style="background-color: #374131; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold; font-size: 14px;">
        📁 View Updated Plans &amp; Specifications
      </a>
    </td>
    <td>
      <a href="${finalFormLink}" style="background-color: #374131; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 4px; display: inline-block; font-weight: bold; font-size: 14px;">
        📝 Submit Estimate
      </a>
    </td>
  </tr>
</table>

<h3 style="color: #3f512b;">Questions &amp; Support</h3>
<p>If you have any questions, require clarifications regarding the plan updates, or if you encounter any issues accessing the project plans or the submission form, please reply directly to this email.</p>

<p>We look forward to receiving your bid and the potential opportunity to work together.</p>

<p>Best Regards,</p>
<br>
<strong>${senderHeader}</strong><br>
${senderRoleHtml}e. ${senderEmail}<br>
w. ${senderWebsite}`;
  }, [
    project,
    scope,
    tenderDeadline,
    driveLink,
    formLink,
    activeSender,
    includePlanUpdates,
    planUpdatesText,
    includeDetailedScope,
    detailedScopeText
  ]);

  const generatedPlainText = useMemo(() => {
    if (!project || !scope) return '';
    const projectName = project.name || 'Construction Project';
    const projectAbbreviation = project.code || 'PRJ';
    const projectLocation = project.location || 'Calgary, AB';
    const scopeName = scope.name;
    const finalDeadline = tenderDeadline || 'TBD';
    const finalDriveLink = driveLink.trim() || '#';
    const finalFormLink = formLink.trim() || '#';

    const senderHeader = activeSender.name.toUpperCase();
    const senderRoleText = activeSender.role ? `${activeSender.role}\n` : '';
    const senderEmail = activeSender.email;
    const senderWebsite = activeSender.website || 'thezenithgroup.ca';

    const cleanPlanUpdates = planUpdatesText.trim();
    const planUpdatesPlain =
      includePlanUpdates && cleanPlanUpdates
        ? `\nPLAN UPDATES & DRAWING REVISIONS:\n${cleanPlanUpdates}\n`
        : '';

    const cleanDetailedScope = detailedScopeText.trim();
    const detailedScopePlain =
      includeDetailedScope && cleanDetailedScope
        ? `\nDetailed Scope of Work:\n${cleanDetailedScope}\n`
        : '';

    return `${previewGreeting}

Please be advised that the project plans and drawings package for ${projectName} have been updated for the ${scopeName} scope of work.

Project Overview & Deadline:
- Project Name: ${projectName} (${projectAbbreviation})
- Location: ${projectLocation}
- Scope of Work: ${scopeName}
${planUpdatesPlain}${detailedScopePlain}
--------------------------------------------------
⚠️ SUBMISSION DEADLINE: ${finalDeadline}
Please note: To maintain a fair procurement process, NO quotes or proposals will be accepted past this deadline under any circumstances.
--------------------------------------------------

Project Documents & Submission Form:
- Please click on “View Updated Plans & Specifications” to view and download all updated project plans, drawings, and specifications:
  ${finalDriveLink}

- To submit your quote or revised estimate, please click on “Submit Estimate” to access our estimate submission form:
  ${finalFormLink}

Questions & Support:
If you have any questions, require clarifications regarding the plan updates, or if you encounter any issues accessing the project plans or the submission form, please reply directly to this email.

We look forward to receiving your bid and the potential opportunity to work together.

Best Regards,

${senderHeader}
${senderRoleText}e. ${senderEmail}
w. ${senderWebsite}`;
  }, [
    project,
    scope,
    tenderDeadline,
    driveLink,
    formLink,
    activeSender,
    includePlanUpdates,
    planUpdatesText,
    includeDetailedScope,
    detailedScopeText
  ]);

  if (!isOpen || !scope || !project) return null;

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
      onNotify?.('Please select at least one contractor with a valid email address.');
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

      onNotify?.(`Dispatched Plan Updates & Submission Form for "${scope.name}" via ${engine} to ${validEmails.length} contractors (BCC).`);
      onClose();
    } catch (err: any) {
      onNotify?.(`Error sending plan update email: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsDispatching(false);
    }
  };

  const isAnySelected = selectedKeys.length > 0;
  const scopeTradesCount = allRecipients.filter((r) => r.isOnScope).length;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
      <div className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 rounded-xl shadow-md">
              <FileText className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-extrabold text-sm sm:text-base text-white">
                  Plan Updates &amp; Drawings Notification Dispatcher
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-900/60 text-blue-200 rounded-full border border-blue-700/80">
                  {project.code} • Phase {scope.phaseId}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Scope: <strong className="text-white">{scope.name}</strong> &bull; Target Project: <span className="text-slate-300">{project.name}</span>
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
                  ? 'border-blue-600 text-blue-700 bg-white shadow-xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Configure &amp; Select Contractors</span>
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

          <div className="hidden sm:flex items-center gap-2 pb-2">
            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Lock className="w-3 h-3 text-blue-600" />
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
                    <Mail className="w-4 h-4 text-blue-600" />
                    <span className="text-xs font-bold text-slate-800">
                      Email Dispatch Engine: Google Gmail API
                    </span>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    hasGoogleToken
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : 'bg-blue-100 text-blue-800 border-blue-200'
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
                accentColor="blue"
              />

              {/* Top Configuration Grid: Deadline Picker & Drive/Form Links */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7">
                  <TenderDeadlinePicker
                    value={tenderDeadline}
                    onChange={setTenderDeadline}
                    accentColor="blue"
                    initialDaysOffset={5}
                  />
                </div>

                <div className="lg:col-span-5 flex flex-col gap-3">
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 flex-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <FolderOpen className="w-4 h-4 text-blue-600" />
                        <span>Updated Plans Google Drive Link</span>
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
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-[10px] text-slate-500">
                      Shared folder containing the updated drawings and specs.
                    </p>
                  </div>

                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 flex-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        <span>Scope Google Form Link</span>
                      </label>
                      {formLink && (
                        <a
                          href={formLink}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] text-emerald-600 font-bold hover:underline inline-flex items-center gap-0.5"
                        >
                          <span>Test</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <input
                      type="url"
                      value={formLink}
                      onChange={(e) => setFormLink(e.target.value)}
                      placeholder="https://docs.google.com/forms/d/e/.../viewform"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-[10px] text-slate-500">
                      Google Form for contractor estimate submissions.
                    </p>
                  </div>
                </div>
              </div>

              {/* Bold & Clear Plan Updates / What Changed Box */}
              <div className="bg-blue-50/70 border-2 border-blue-300 rounded-xl p-4 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includePlanUpdates}
                      onChange={(e) => setIncludePlanUpdates(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs font-extrabold text-slate-900">
                      Include Plan Updates &amp; Drawing Revisions in Email (Bold &amp; Highlighted)
                    </span>
                  </label>
                  <span className="px-2.5 py-0.5 text-[10px] font-extrabold bg-blue-200/80 text-blue-900 rounded-full">
                    Bold Revision Notice
                  </span>
                </div>
                {includePlanUpdates && (
                  <textarea
                    rows={4}
                    value={planUpdatesText}
                    onChange={(e) => setPlanUpdatesText(e.target.value)}
                    placeholder="Note what changed in the plans or what has been updated for this scope (e.g., Addendum #2 / Revised IFC Drawings uploaded — updated foundation wall thickness on S1.1, revised window opening sizes, and updated civil grading)..."
                    className="w-full px-3.5 py-2.5 bg-white border border-blue-300 rounded-lg text-xs font-bold text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}
              </div>

              {/* Optional Detailed Scope of Work Box */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeDetailedScope}
                      onChange={(e) => setIncludeDetailedScope(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-xs font-bold text-slate-800">
                      Include Detailed Scope of Work in Tender Email
                    </span>
                  </label>
                  {isArkhamProject && (
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-100 text-blue-800 rounded-full">
                      Arkham Place Default
                    </span>
                  )}
                </div>
                {includeDetailedScope && (
                  <textarea
                    rows={3}
                    value={detailedScopeText}
                    onChange={(e) => setDetailedScopeText(e.target.value)}
                    placeholder="Detailed scope of work from the tender form..."
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}
              </div>

              {/* Recipient Selection */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 text-white p-3.5 rounded-xl">
                  <div className="flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-blue-400" />
                    <div>
                      <h4 className="font-bold text-xs">Select Recipient Subtrades &amp; Contractors</h4>
                      <p className="text-[10px] text-slate-400">
                        {selectedKeys.length} contractors selected ({validEmails.length} with verified email address)
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {scopeTradesCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedKeys(allRecipients.filter((r) => r.isOnScope).map((r) => r.key))
                        }
                        className="px-2.5 py-1 text-[11px] font-bold bg-blue-950 text-blue-300 border border-blue-700/80 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer"
                      >
                        Select Scope Trades ({scopeTradesCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (isAnySelected) {
                          setSelectedKeys([]);
                        } else {
                          setSelectedKeys(filteredRecipients.map((r) => r.key));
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
                    placeholder="Search scope trades or contact directory by company, name, category, or email..."
                    className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800"
                  />
                </div>

                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                  {filteredRecipients.map((item) => {
                    const isChecked = selectedKeys.includes(item.key);
                    const currentEmail = (customEmails[item.key] ?? item.email ?? '').trim();
                    const hasValidEmail = Boolean(currentEmail && currentEmail.includes("@"));

                    return (
                      <div
                        key={item.key}
                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                          isChecked ? 'bg-blue-50/40' : 'hover:bg-slate-50'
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
                              {item.isOnScope && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-blue-100 text-blue-800 rounded">
                                  Active on Scope
                                </span>
                              )}
                              {item.actionStatus && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded">
                                  {item.actionStatus}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">
                              {item.contractorName}
                              {item.categoryLabel ? ` • ${item.categoryLabel}` : ''}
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
                                className="w-full px-2.5 py-1 bg-amber-50/60 border border-amber-300 rounded-md text-[11px] font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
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
                  <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-500/20 text-blue-300 rounded-full border border-blue-500/30">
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
                  Please be advised that the project plans and drawings package for <strong>{project.name}</strong> have
                  been updated for the <strong>{scope.name}</strong> scope of work.
                </p>

                <h3 className="font-bold text-sm tracking-tight pt-1" style={{ color: '#3f512b' }}>
                  Project Overview &amp; Deadline
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    <strong>Project Name:</strong> {project.name} ({project.code})
                  </li>
                  <li>
                    <strong>Location:</strong> {project.location || 'Calgary, AB'}
                  </li>
                  <li>
                    <strong>Scope of Work:</strong> {scope.name}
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

                {includeDetailedScope && detailedScopeText.trim() && (
                  <div className="space-y-1.5 pt-1">
                    <h3 className="font-bold text-sm tracking-tight" style={{ color: '#3f512b' }}>
                      Detailed Scope of Work
                    </h3>
                    <div
                      style={{
                        backgroundColor: '#f8fafc',
                        borderLeft: '4px solid #374131',
                        padding: '12px 16px',
                        borderRadius: '4px',
                        color: '#1e293b',
                        fontSize: '13px',
                        lineHeight: 1.6,
                        whiteSpace: 'pre-line'
                      }}
                    >
                      {detailedScopeText.trim()}
                    </div>
                  </div>
                )}

                {/* Deadline Callout Box */}
                <div style={{ backgroundColor: '#fef2f2', borderLeft: '4px solid #dc2626', padding: '12px 16px', margin: '16px 0', borderRadius: '4px' }}>
                  <p style={{ color: '#991b1b', fontWeight: 'bold', margin: 0, fontSize: '14px' }}>
                    ⚠️ Submission Deadline: {tenderDeadline || 'TBD'}
                  </p>
                  <p style={{ color: '#7f1d1d', margin: '4px 0 0 0', fontSize: '13px' }}>
                    Please note: To maintain a fair procurement process, <strong>no quotes or proposals will be accepted past this deadline</strong> under any circumstances.
                  </p>
                </div>

                <h3 className="font-bold text-sm tracking-tight pt-1" style={{ color: '#3f512b' }}>
                  Project Documents &amp; Submission Form
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    Please click on “View Updated Plans &amp; Specifications” to view and download all updated project
                    plans, drawings, and specifications available in the project folder linked below.
                  </li>
                  <li>
                    To submit your quote or revised estimate, please click on “Submit Estimate”. This link takes you to
                    our estimate submission form, please review the instructions prior to submitting your quote.
                  </li>
                </ul>

                <table role="presentation" border={0} cellPadding={0} cellSpacing={0} style={{ margin: '20px 0' }}>
                  <tbody>
                    <tr>
                      <td style={{ paddingRight: '16px' }}>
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
                      <td>
                        <a
                          href={formLink}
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
                          📝 Submit Estimate
                        </a>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <h3 className="font-bold text-sm tracking-tight pt-1" style={{ color: '#3f512b' }}>
                  Questions &amp; Support
                </h3>
                <p className="text-xs">
                  If you have any questions, require clarifications regarding the plan updates, or if you encounter any
                  issues accessing the project plans or the submission form, please reply directly to this email.
                </p>

                <p className="text-xs">
                  We look forward to receiving your bid and the potential opportunity to work together.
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
                className="w-full p-4 font-mono text-[11px] bg-slate-950 text-blue-200 rounded-xl border border-slate-800 focus:outline-none select-all"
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
