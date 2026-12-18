const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

initializeApp();

const DATABASE_ID = "ai-studio-tendertrackingap-9f434cfb-0357-4e18-b5cb-149e70c03d8a";
const db = getFirestore(DATABASE_ID);

const APPS_SCRIPT_DISPATCHER =
  "https://script.google.com/a/macros/thezenithgroup.ca/s/AKfycby8WGdj9nbiZ7gILzjXL6FjjJJMbcPMR4OHB9S4oNk42VRfQXSYEBhxpTZ1zp37vjjx/exec";

const RECIPIENT_EMAILS = "info@thezenithgroup.ca";

function normalizeDriveUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) {
    return "https://drive.google.com/file/d/" + s + "/view";
  }
  const openMatch = s.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/i);
  if (openMatch) {
    return "https://drive.google.com/file/d/" + openMatch[1] + "/view";
  }
  return s;
}

function getDocDedupKey(url) {
  const m = String(url || "").match(/(?:\/d\/|[?&]id=)([a-zA-Z0-9_-]{15,})/);
  return m ? "drive:" + m[1] : String(url || "").trim().toLowerCase();
}

function extractAllQuoteDocs(quote) {
  const results = [];
  const seen = new Set();
  const addDoc = (rawUrl, rawName) => {
    const cleanUrl = normalizeDriveUrl(rawUrl);
    if (!cleanUrl || (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://"))) return;
    const key = getDocDedupKey(cleanUrl);
    if (seen.has(key)) return;
    seen.add(key);
    const cleanName = String(rawName || "").trim();
    const isGeneric = !cleanName || /^(view|open|uc|edit)(\.pdf)?$/i.test(cleanName);
    results.push({
      url: cleanUrl,
      name: isGeneric ? "" : cleanName
    });
  };

  const scanValue = (val) => {
    if (!val) return;
    if (typeof val === "string") {
      val.split(/[\r\n,;]+/).map((p) => p.trim()).filter(Boolean).forEach((p) => addDoc(p, ""));
    } else if (Array.isArray(val)) {
      val.forEach(scanValue);
    } else if (typeof val === "object") {
      if (val.url || val.fileUrl || val.link) {
        const u = val.url || val.fileUrl || val.link;
        if (typeof u === "string" && /[\r\n,;]/.test(u)) scanValue(u);
        else addDoc(u, val.name || val.fileName || val.title || "");
      } else if (val.id && /^[a-zA-Z0-9_-]{20,}$/.test(String(val.id))) {
        addDoc(String(val.id), val.name || "");
      }
    }
  };

  scanValue(quote.attachedDocs);
  scanValue(quote.attachments);
  scanValue(quote.docUrls);
  scanValue(quote.fileUrls);
  scanValue(quote.docUrl);
  scanValue(quote.attachmentUrl);
  return results;
}

exports.onQuoteSubmitted = onDocumentWritten(
  {
    document: "quotes/{quoteId}",
    database: DATABASE_ID,
    region: "us-west1"
  },
  async (event) => {
    if (!event.data.after.exists) return;

    const beforeData = event.data.before.exists ? event.data.before.data() : null;
    const quote = event.data.after.data();
    if (quote.skipCloudNotification) return;

    const afterDocs = extractAllQuoteDocs(quote);
    const beforeDocs = beforeData ? extractAllQuoteDocs(beforeData) : [];

    if (beforeData) {
      const priceChanged =
        beforeData.quotedFigure !== quote.quotedFigure ||
        beforeData.enteredAmount !== quote.enteredAmount;
      const isRevision =
        quote.actionStatus === "Revision Submitted" &&
        beforeData.actionStatus !== "Revision Submitted";
      const newDocsAdded = afterDocs.length > beforeDocs.length;
      if (!priceChanged && !isRevision && !newDocsAdded) {
        return;
      }
    }

    const companyName = (quote.companyName || quote.contractorName || "Subtrade Contractor").trim();
    const projectName = (quote.projectName || "General Project").trim();
    const tradeScope = (quote.trade || quote.tradeScope || quote.tenderItem || "General Scope").trim();
    const costCode = (quote.costCode || "Unassigned").trim();
    const contractorEmail = (quote.email || quote.emailAddress || "").trim();
    const notes = (quote.notes || "").trim();
    const isRevision = quote.actionStatus === "Revision Submitted";

    const rawAmount = quote.quotedFigure ?? quote.enteredAmount ?? quote.amount ?? 0;
    const formattedAmount =
      "$" +
      Number(rawAmount).toLocaleString("en-CA", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });

    const subject = isRevision
      ? "Revised Quote Submission: " + companyName + " - " + projectName + " (" + tradeScope + ")"
      : "New Quote Submission: " + companyName + " - " + projectName + " (" + tradeScope + ")";

    const companyHtml = contractorEmail && contractorEmail.toLowerCase() !== companyName.toLowerCase()
      ? companyName + " (<a href=\\"mailto:" + contractorEmail + "\\" style=\\"color: #2563eb; text-decoration: none;\\">" + contractorEmail + "</a>)"
      : (companyName.includes("@")
        ? "<a href=\\"mailto:" + companyName + "\\" style=\\"color: #2563eb; text-decoration: none;\\">" + companyName + "</a>"
        : companyName);

    const buttonsHtml = afterDocs.length > 0
      ? "<div style=\\"margin-top: 18px;\\">" +
        afterDocs.map((d, idx) => {
          const label = afterDocs.length === 1
            ? "\\uD83D\\uDCC4 View Attached Quote"
            : (d.name ? "\\uD83D\\uDCC4 View Quote " + (idx + 1) + " (" + d.name + ")" : "\\uD83D\\uDCC4 View Attached Quote " + (idx + 1));
          return "<a href=\\"" + d.url + "\\" target=\\"_blank\\" style=\\"display: inline-block; background-color: #3b66f5; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-weight: bold; font-size: 13px; margin: 0 10px 10px 0;\\">" + label + "</a>";
        }).join("") +
        "</div>"
      : "";

    const notesHtml = notes
      ? "<p style=\\"margin: 0 0 4px 0; font-weight: bold; color: #0f172a;\\">Notes:</p>" +
        "<p style=\\"margin: 0 0 16px 0; color: #334155; white-space: pre-line;\\">" + notes + "</p>"
      : "";

    const htmlBody =
      "<div style=\\"font-family: Arial, Helvetica, sans-serif; max-width: 600px; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background-color: #ffffff; color: #0f172a; line-height: 1.5;\\">" +
        "<div style=\\"background-color: #0f172a; padding: 20px 24px; color: #ffffff;\\">" +
          "<h2 style=\\"margin: 0; font-size: 18px; font-weight: 700; color: #ffffff;\\">" +
            (isRevision ? "Revised Quote Submission Received" : "New Quote Submission Received") +
          "</h2>" +
          "<p style=\\"margin: 5px 0 0 0; font-size: 13px; color: #94a3b8;\\">The Zenith Group Tender Tracker</p>" +
        "</div>" +
        "<div style=\\"padding: 24px; font-size: 14px; background-color: #ffffff;\\">" +
          "<p style=\\"margin: 0 0 12px 0;\\"><strong>Project:</strong> " + projectName + "</p>" +
          "<p style=\\"margin: 0 0 12px 0;\\"><strong>Company:</strong> " + companyHtml + "</p>" +
          "<p style=\\"margin: 0 0 12px 0;\\"><strong>Scope of Work:</strong> " + tradeScope + " (Cost Code: " + costCode + ")</p>" +
          "<p style=\\"margin: 0 0 16px 0;\\"><strong>Quoted Total (excl. GST):</strong> <span style=\\"color: #16a34a; font-weight: 700;\\">" + formattedAmount + "</span></p>" +
          notesHtml +
          buttonsHtml +
        "</div>" +
      "</div>";

    try {
      await fetch(APPS_SCRIPT_DISPATCHER, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          to: RECIPIENT_EMAILS,
          subject: subject,
          htmlBody: htmlBody
        })
      });
    } catch (err) {
      console.error("[Notification Error] Email dispatch failed:", err);
    }

    try {
      let chatWebhookUrl = process.env.GOOGLE_CHAT_WEBHOOK_URL || "";
      if (!chatWebhookUrl) {
        const cfgSnap = await db.collection("settings").doc("notifications").get();
        if (cfgSnap.exists && cfgSnap.data().chatWebhookUrl) {
          chatWebhookUrl = String(cfgSnap.data().chatWebhookUrl).trim();
        }
      }
      if (chatWebhookUrl) {
        const docLines = afterDocs.map((d, i) => {
          const lbl = afterDocs.length === 1 ? "View Attached Quote" : ("View Attached Quote " + (i + 1) + (d.name ? " - " + d.name : ""));
          return "\\uD83D\\uDCC4 <" + d.url + "|" + lbl + ">";
        }).join("\\n");
        const chatText =
          "*" + (isRevision ? "Revised Quote Submission Received" : "New Quote Submission Received") + "*\\n" +
          "*Project:* " + projectName + "\\n" +
          "*Company:* " + companyName + (contractorEmail ? " (" + contractorEmail + ")" : "") + "\\n" +
          "*Scope of Work:* " + tradeScope + " (Cost Code: " + costCode + ")\\n" +
          "*Quoted Total (excl. GST):* " + formattedAmount +
          (notes ? "\\n*Notes:* " + notes : "") +
          (docLines ? "\\n" + docLines : "");
        await fetch(chatWebhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json; charset=UTF-8" },
          body: JSON.stringify({ text: chatText })
        });
      }
    } catch (chatErr) {
      console.warn("[Chat Notification Notice]:", chatErr);
    }
  }
);

exports.processScheduledEmails = onSchedule(
  {
    schedule: "every 1 minutes",
    region: "us-west1",
    timeZone: "America/Edmonton"
  },
  async () => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const snapshot = await db
      .collection("scheduled_emails")
      .where("status", "==", "pending")
      .get();

    if (snapshot.empty) return;

    for (const docSnap of snapshot.docs) {
      const job = docSnap.data();
      const scheduledMs = Date.parse(job.scheduledTime || "");
      if (isNaN(scheduledMs) || scheduledMs > nowMs) continue;

      const claimed = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(docSnap.ref);
        if (!fresh.exists || fresh.data().status !== "pending") return false;
        tx.update(docSnap.ref, { status: "dispatching", updatedAt: nowIso });
        return true;
      });
      if (!claimed) continue;

      try {
        const rawEmails = Array.isArray(job.recipientEmails) ? job.recipientEmails : [];
        const cleanedBcc = Array.from(
          new Set(
            rawEmails
              .map((e) => String(e || "").trim())
              .filter((e) => e.includes("@") && e.toLowerCase() !== "info@thezenithgroup.ca")
          )
        );

        if (cleanedBcc.length === 0) {
          await docSnap.ref.update({
            status: "cancelled",
            errorMessage: "No valid contractor email addresses stored on scheduled job.",
            updatedAt: new Date().toISOString()
          });
          continue;
        }

        const subject =
          job.subject ||
          (job.type === "reminder"
            ? "Tender Follow-up: " + (job.projectName || "Project") + " - " + (job.scopeName || "Scope") + " Estimate Reminder"
            : "Estimate Request: " + (job.projectName || "Project") + " - " + (job.scopeName || "Scope"));

        const htmlBody =
          job.generatedHtml ||
          "<p>Hello,</p><p>Please review the tender package for <strong>" + (job.projectName || "Project") + " - " + (job.scopeName || "Scope") + "</strong> (Deadline: " + (job.tenderDeadline || "TBD") + ").</p>";

        const ccString = Array.isArray(job.ccEmails)
          ? job.ccEmails.filter(Boolean).join(", ")
          : String(job.ccEmails || "").trim();

        const response = await fetch(APPS_SCRIPT_DISPATCHER, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            to: "info@thezenithgroup.ca",
            subject,
            htmlBody,
            cc: ccString,
            bcc: cleanedBcc,
            bccArray: cleanedBcc
          })
        });

        const respText = await response.text();
        let parsed = {};
        try { parsed = JSON.parse(respText); } catch (_) {}

        const isSuccess =
          response.ok &&
          (parsed.status === "success" ||
            parsed.result === "success" ||
            parsed.status === "ok" ||
            parsed.success === true ||
            !parsed.error);

        if (!isSuccess) {
          throw new Error(parsed.message || parsed.error || respText || ("HTTP " + response.status));
        }

        const dispatchedAt = new Date().toISOString();
        await docSnap.ref.update({
          status: "dispatched",
          dispatchedAt,
          updatedAt: dispatchedAt
        });

        if (job.projectId && job.scopeId) {
          const projRef = db.collection("projects").doc(job.projectId);
          const projSnap = await projRef.get();
          if (projSnap.exists) {
            const projData = projSnap.data();
            const updatedScopes = (projData.scopes || []).map((s) => {
              if (s.id !== job.scopeId) return s;
              if (job.type === "reminder") {
                return { ...s, scheduledReminder: { ...(s.scheduledReminder || job), status: "dispatched", dispatchedAt } };
              }
              return { ...s, scheduledInvite: { ...(s.scheduledInvite || job), status: "dispatched", dispatchedAt } };
            });
            await projRef.update({ scopes: updatedScopes, updatedAt: dispatchedAt });
          }
        }
      } catch (err) {
        await docSnap.ref.update({
          status: "pending",
          lastError: String(err.message || err),
          updatedAt: new Date().toISOString()
        });
      }
    }
  }
);