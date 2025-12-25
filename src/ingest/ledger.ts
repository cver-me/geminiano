/**
 * Ledger Operations
 *
 * Append events to the journal (ledger) and regenerate state.
 */

import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import type {
  LedgerEvent,
  InvoiceFinalizedEvent,
  CreditNoteIssuedEvent,
  PaymentReceivedEvent,
  VoidedNumberEvent,
  DerivedState,
  PendingPayment,
  InvoiceSummary,
} from "../types/index";
import { parseFatturaPAContent, type ParsedInvoice } from "./fatturapa";
import { loadClients, upsertClient, saveClients } from "./clients";
import { getThresholdPolicy } from "../policy";
import {
  LEDGER_PATH,
  STATE_PATH,
  DASHBOARD_PATH,
} from "../config/paths";

/**
 * Generate a unique event ID
 */
function generateEventId(): string {
  const count = countEvents() + 1;
  return `evt_${String(count).padStart(3, "0")}`;
}

/**
 * Count existing events in the ledger
 */
function countEvents(): number {
  if (!existsSync(LEDGER_PATH)) return 0;
  const content = readFileSync(LEDGER_PATH, "utf-8");
  const lines = content
    .split("\n")
    .filter((l) => l.trim() && !l.startsWith("event_id"));
  return lines.length;
}

/**
 * Append an event to the ledger
 */
function appendEvent(
  eventId: string,
  type: string,
  timestamp: string,
  data: Record<string, unknown>
): void {
  // Ensure directory exists
  const dir = LEDGER_PATH.substring(0, LEDGER_PATH.lastIndexOf("/"));
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  // Create header if file doesn't exist or is empty/missing header
  const needsHeader =
    !existsSync(LEDGER_PATH) ||
    readFileSync(LEDGER_PATH, "utf-8").trim() === "" ||
    !readFileSync(LEDGER_PATH, "utf-8").startsWith("event_id");

  if (needsHeader) {
    writeFileSync(LEDGER_PATH, "event_id,type,timestamp,data\n");
  }

  // Escape JSON for CSV
  const jsonData = JSON.stringify(data).replace(/"/g, '""');
  const line = `${eventId},${type},${timestamp},"${jsonData}"\n`;

  appendFileSync(LEDGER_PATH, line);
}

/**
 * Check if an event_id already exists in the ledger (idempotency guard)
 */
function eventExists(eventId: string): boolean {
  if (!existsSync(LEDGER_PATH)) return false;
  const content = readFileSync(LEDGER_PATH, "utf-8");
  return content.includes(`${eventId},`);
}

export interface AppendLedgerResult {
  success: boolean;
  event_id: string;
  was_duplicate: boolean;
  error: string | null;
}

/**
 * Append a ledger event using the canonical write path.
 *
 * This is the single entry point for ledger writes inside the ingest layer.
 * It enforces idempotency by event_id and regenerates derived state on success.
 */
export function appendLedgerEvent(event: LedgerEvent): AppendLedgerResult {
  if (eventExists(event.event_id)) {
    return {
      success: true,
      event_id: event.event_id,
      was_duplicate: true,
      error: null,
    };
  }

  try {
    const { type, event_id, timestamp, ...data } = event as LedgerEvent & {
      [key: string]: unknown;
    };
    appendEvent(event_id, type, timestamp, data);

    // Regenerate state after append
    regenerateState();

    return {
      success: true,
      event_id: event.event_id,
      was_duplicate: false,
      error: null,
    };
  } catch (err) {
    return {
      success: false,
      event_id: event.event_id,
      was_duplicate: false,
      error: `Failed to append to ledger: ${err}`,
    };
  }
}

/**
 * Check if an INVOICE_FINALIZED event already exists for a given invoice_id.
 * Used for idempotency: re-imports of the same invoice are no-ops.
 */
function invoiceExistsInLedger(invoiceId: string): boolean {
  const events = parseLedger();
  return events.some(
    (e) =>
      e.type === "INVOICE_FINALIZED" &&
      (e as InvoiceFinalizedEvent).invoice_id === invoiceId
  );
}

/**
 * Import a FatturaPA XML and add it to the ledger.
 *
 * IDEMPOTENT: If an invoice with the same invoice_id already exists,
 * returns success with was_duplicate: true and does NOT append a new event.
 */
export function importInvoice(xmlContent: string): {
  success: boolean;
  invoiceId: string | null;
  errors: string[];
  was_duplicate?: boolean;
} {
  const errors: string[] = [];

  // Parse the XML
  let invoice: ParsedInvoice;
  try {
    invoice = parseFatturaPAContent(xmlContent);
  } catch (err) {
    return {
      success: false,
      invoiceId: null,
      errors: [`Failed to parse XML: ${err}`],
    };
  }

  // Extract or generate invoice ID
  const invoiceNumber = invoice.invoiceNumber.includes("/")
    ? parseInt(invoice.invoiceNumber.split("/")[0], 10)
    : parseInt(invoice.invoiceNumber, 10);

  if (isNaN(invoiceNumber)) {
    errors.push(`Invalid invoice number: ${invoice.invoiceNumber}`);
    return { success: false, invoiceId: null, errors };
  }

  const invoiceId = `inv_${String(invoiceNumber).padStart(3, "0")}_${
    invoice.year
  }`;

  // ─────────────────────────────────────────────────────────────────────────
  // IDEMPOTENCY CHECK: If invoice already exists, return early as no-op
  // ─────────────────────────────────────────────────────────────────────────
  if (invoiceExistsInLedger(invoiceId)) {
    console.log(`  [=] Invoice already imported (idempotent skip): ${invoiceId}`);
    return {
      success: true,
      invoiceId,
      errors: [],
      was_duplicate: true,
    };
  }

  // Upsert the client
  const db = loadClients();
  const { client, isNew } = upsertClient(db, {
    name: invoice.client.name,
    vat_id: invoice.client.vatId,
    codice_fiscale: invoice.client.codiceFiscale,
    pec: invoice.client.pec,
    sdi_code: invoice.client.sdiCode || "0000000",
    address: invoice.client.address,
    contact_email: null,
    notes: null,
  });
  if (isNew) {
    saveClients(db);
    console.log(`  [+] New client added: ${client.name}`);
  }

  // Create the ledger event with a deterministic event ID based on invoice_id
  // This makes future re-imports idempotent even if the check above is bypassed
  const eventId = `evt_import_${invoiceId}`;
  const timestamp = new Date().toISOString();

  const event: InvoiceFinalizedEvent = {
    type: "INVOICE_FINALIZED",
    event_id: eventId,
    timestamp,
    invoice_id: invoiceId,
    invoice_number: invoiceNumber,
    series: null,
    year: invoice.year,
    issue_date: invoice.issueDate,
    total: invoice.totalAmount,
    counterparty_name: invoice.client.name,
    counterparty_vat: invoice.client.vatId,
    counterparty_cf: invoice.client.codiceFiscale,
    description: invoice.description,
  };

  const appendResult = appendLedgerEvent(event);
  if (!appendResult.success) {
    return {
      success: false,
      invoiceId: null,
      errors: [appendResult.error || "Failed to append invoice event"],
      was_duplicate: appendResult.was_duplicate,
    };
  }

  return {
    success: true,
    invoiceId,
    errors,
    was_duplicate: appendResult.was_duplicate,
  };
}

/**
 * Find invoice in state
 */
function findInvoiceInState(invoiceId: string): {
  found: boolean;
  total: Decimal;
  paid: Decimal;
  outstanding: Decimal;
  counterparty: string;
} | null {
  if (!existsSync(STATE_PATH)) return null;

  try {
    const state = JSON.parse(readFileSync(STATE_PATH, "utf-8")) as DerivedState;
    const invoice = state.invoices_index?.find(
      (inv) => inv.invoice_id === invoiceId
    );

    if (!invoice) return null;

    return {
      found: true,
      total: new Decimal(invoice.total),
      paid: new Decimal(invoice.amount_paid),
      outstanding: new Decimal(invoice.amount_outstanding),
      counterparty: invoice.counterparty,
    };
  } catch {
    return null;
  }
}

/**
 * Record a payment received
 *
 * Validates:
 * - Invoice exists in ledger
 * - Payment doesn't exceed outstanding amount (by default)
 */
export function recordPayment(
  invoiceId: string,
  amount: string,
  paymentDate: string,
  paymentMethod: string = "bonifico",
  notes: string | null = null,
  allowOverpayment: boolean = false
): { success: boolean; errors: string[]; outstanding_after?: string } {
  const errors: string[] = [];

  // Validate payment amount
  const paymentAmount = new Decimal(amount);
  if (paymentAmount.isNegative() || paymentAmount.isZero()) {
    errors.push("Payment amount must be positive");
    return { success: false, errors };
  }

  // Validate date format
  if (!paymentDate || !/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
    errors.push("Payment date must be in YYYY-MM-DD format");
    return { success: false, errors };
  }

  // Find invoice and validate
  const invoiceInfo = findInvoiceInState(invoiceId);

  if (!invoiceInfo) {
    errors.push(`Invoice not found: ${invoiceId}`);
    return { success: false, errors };
  }

  // Check for overpayment
  if (!allowOverpayment && paymentAmount.greaterThan(invoiceInfo.outstanding)) {
    errors.push(
      `Payment amount (€${paymentAmount.toFixed(
        2
      )}) exceeds outstanding balance (€${invoiceInfo.outstanding.toFixed(2)})`
    );
    return { success: false, errors };
  }

  // Record the payment via canonical ledger append
  const eventId = generateEventId();
  const timestamp = new Date().toISOString();

  const event: PaymentReceivedEvent = {
    type: "PAYMENT_RECEIVED",
    event_id: eventId,
    timestamp,
    payment_date: paymentDate,
    amount: paymentAmount.toFixed(2),
    invoice_id: invoiceId,
    payment_method: paymentMethod,
    notes,
  };

  const appendResult = appendLedgerEvent(event);
  if (!appendResult.success) {
    return {
      success: false,
      errors: [appendResult.error || "Ledger write failed"],
    };
  }

  // Re-read state for outstanding amount (handles idempotent duplicates safely)
  const updated = findInvoiceInState(invoiceId);
  const outstandingAfter = updated ? updated.outstanding.toFixed(2) : "0.00";

  return {
    success: true,
    errors: [],
    outstanding_after: outstandingAfter,
  };
}

/**
 * Parse ledger CSV
 */
function parseLedger(): LedgerEvent[] {
  if (!existsSync(LEDGER_PATH)) return [];

  const content = readFileSync(LEDGER_PATH, "utf-8");
  const lines = content
    .split("\n")
    .filter((l) => l.trim() && !l.startsWith("event_id"));

  const events: LedgerEvent[] = [];

  for (const line of lines) {
    try {
      // Parse CSV with quoted JSON
      const match = line.match(/^([^,]+),([^,]+),([^,]+),"(.+)"$/);
      if (match) {
        const [, eventId, type, timestamp, jsonData] = match;
        const data = JSON.parse(jsonData.replace(/""/g, '"'));
        events.push({
          event_id: eventId,
          type,
          timestamp,
          ...data,
        } as LedgerEvent);
      } else {
        // Try unquoted - find first 3 commas, rest is JSON
        const firstComma = line.indexOf(",");
        const secondComma = line.indexOf(",", firstComma + 1);
        const thirdComma = line.indexOf(",", secondComma + 1);

        if (thirdComma > 0) {
          const eventId = line.substring(0, firstComma);
          const type = line.substring(firstComma + 1, secondComma);
          const timestamp = line.substring(secondComma + 1, thirdComma);
          const jsonPart = line.substring(thirdComma + 1);
          const data = JSON.parse(jsonPart.replace(/""/g, '"'));
          events.push({
            event_id: eventId,
            type,
            timestamp,
            ...data,
          } as LedgerEvent);
        }
      }
    } catch (err) {
      console.warn(
        `[Ledger] Skipping malformed line: ${line.substring(0, 50)}...`,
        err
      );
    }
  }

  return events;
}

/**
 * Regenerate derived state from ledger
 *
 * IMPORTANT: Per PROJECT_FORFETTARIO.md §2.1, thresholds are based on
 * "compensi percepiti" (cash basis / collected revenue). This means:
 * - ytd_invoiced = sum of invoices ISSUED in current year
 * - ytd_collected = sum of payments RECEIVED in current year (regardless of invoice year!)
 */
/**
 * Generate series key for per-series numbering
 */
function seriesKey(year: number, series: string | null): string {
  return `${year}::${series ?? "default"}`;
}

export function regenerateState(): DerivedState {
  const events = parseLedger();
  const currentYear = new Date().getFullYear();

  // Track ALL invoices (not just current year) for payment matching
  const allInvoices = new Map<
    string,
    {
      id: string;
      number: number;
      series: string | null;
      year: number;
      date: string;
      total: Decimal;
      counterparty: string;
      paid: Decimal;
      documentType: "TD01" | "TD04";
      linkedInvoiceId: string | null;
    }
  >();

  // Track per-series numbering (max number per year::series)
  const lastNumberBySeries: Record<string, number> = {};

  // Track voided numbers per series
  const voidedNumbersBySeries: Record<string, Set<number>> = {};

  // Track current year invoices separately for pending payments display
  const currentYearInvoices = new Map<
    string,
    typeof allInvoices extends Map<string, infer V> ? V : never
  >();

  let ytdInvoiced = new Decimal(0);
  let ytdCollected = new Decimal(0);
  let lastInvoiceNumber = 0; // Legacy - for backward compatibility
  let lastInvoiceDate: string | null = null;
  let inpsPaidYtd = new Decimal(0);
  let taxPaidYtd = new Decimal(0);

  // First pass: collect all invoices and voided numbers
  for (const event of events) {
    if (event.type === "INVOICE_FINALIZED") {
      const inv = event as InvoiceFinalizedEvent;
      const total = new Decimal(inv.total);
      const key = seriesKey(inv.year, inv.series);

      const invoiceData = {
        id: inv.invoice_id,
        number: inv.invoice_number,
        series: inv.series,
        year: inv.year,
        date: inv.issue_date,
        total,
        counterparty: inv.counterparty_name,
        paid: new Decimal(0),
        documentType: "TD01" as const, // Regular invoice
        linkedInvoiceId: null,
      };

      allInvoices.set(inv.invoice_id, invoiceData);

      // Track per-series numbering
      const currentMax = lastNumberBySeries[key] ?? 0;
      if (inv.invoice_number > currentMax) {
        lastNumberBySeries[key] = inv.invoice_number;
      }

      // Track current year invoices
      if (inv.year === currentYear) {
        ytdInvoiced = ytdInvoiced.plus(total);
        currentYearInvoices.set(inv.invoice_id, invoiceData);

        // Legacy: track max invoice number for current year (default series)
        if (!inv.series && inv.invoice_number > lastInvoiceNumber) {
          lastInvoiceNumber = inv.invoice_number;
          lastInvoiceDate = inv.issue_date;
        }
      }
    } else if (event.type === "VOIDED_NUMBER") {
      const voided = event as VoidedNumberEvent;
      const key = seriesKey(voided.year, voided.series);

      // Track voided numbers
      if (!voidedNumbersBySeries[key]) {
        voidedNumbersBySeries[key] = new Set();
      }
      voidedNumbersBySeries[key].add(voided.number);

      // Voided numbers also count toward max number tracking
      const currentMax = lastNumberBySeries[key] ?? 0;
      if (voided.number > currentMax) {
        lastNumberBySeries[key] = voided.number;
      }

      // Legacy: track for current year default series
      if (
        voided.year === currentYear &&
        !voided.series &&
        voided.number > lastInvoiceNumber
      ) {
        lastInvoiceNumber = voided.number;
      }
    } else if (event.type === "CREDIT_NOTE_ISSUED") {
      const cn = event as CreditNoteIssuedEvent;
      const total = new Decimal(cn.total);
      const key = seriesKey(cn.year, cn.series);

      const creditNoteData = {
        id: cn.credit_note_id,
        number: cn.credit_note_number,
        series: cn.series,
        year: cn.year,
        date: cn.issue_date,
        total, // Positive value - represents reduction to original invoice
        counterparty: cn.counterparty_name,
        paid: new Decimal(0), // Credit notes don't receive payments
        documentType: "TD04" as const, // Credit note
        linkedInvoiceId: cn.linked_invoice_id,
      };

      allInvoices.set(cn.credit_note_id, creditNoteData);

      // Track per-series numbering for credit notes
      const currentMax = lastNumberBySeries[key] ?? 0;
      if (cn.credit_note_number > currentMax) {
        lastNumberBySeries[key] = cn.credit_note_number;
      }

      // Credit notes reduce YTD invoiced (they're negative adjustments)
      // Only for current year
      if (cn.year === currentYear) {
        // Note: We subtract because credit note reduces billable revenue
        ytdInvoiced = ytdInvoiced.minus(total);
        currentYearInvoices.set(cn.credit_note_id, creditNoteData);
      }

      // Update the linked invoice's paid amount (credit note acts like payment)
      const linkedInvoice = allInvoices.get(cn.linked_invoice_id);
      if (linkedInvoice) {
        linkedInvoice.paid = linkedInvoice.paid.plus(total);
      }
    }
  }

  // Second pass: process payments
  // CRITICAL: ytd_collected is based on PAYMENT DATE, not invoice date (cash basis)
  for (const event of events) {
    if (event.type === "PAYMENT_RECEIVED") {
      const pmt = event as PaymentReceivedEvent;
      const inv = allInvoices.get(pmt.invoice_id);

      if (inv) {
        const amount = new Decimal(pmt.amount);
        inv.paid = inv.paid.plus(amount);

        // Check if payment was received in current year (cash basis)
        const paymentYear = new Date(pmt.payment_date).getFullYear();
        if (paymentYear === currentYear) {
          ytdCollected = ytdCollected.plus(amount);
        }
      }
    } else if (event.type === "INPS_PAYMENT") {
      const inps = event as any;
      // Only count INPS paid in current year
      const paymentYear = new Date(inps.payment_date).getFullYear();
      if (paymentYear === currentYear) {
        inpsPaidYtd = inpsPaidYtd.plus(new Decimal(inps.amount || "0"));
      }
    } else if (event.type === "TAX_PAYMENT") {
      const tax = event as any;
      // Only count tax paid in current year
      const paymentYear = new Date(tax.payment_date).getFullYear();
      if (paymentYear === currentYear) {
        taxPaidYtd = taxPaidYtd.plus(new Decimal(tax.amount || "0"));
      }
    }
  }

  // Use allInvoices for payment tracking on current year invoices
  for (const [id, inv] of allInvoices) {
    if (currentYearInvoices.has(id)) {
      currentYearInvoices.get(id)!.paid = inv.paid;
    }
  }

  // Build invoices index
  const invoicesIndex: InvoiceSummary[] = [];
  for (const inv of allInvoices.values()) {
    const outstanding = inv.total.minus(inv.paid);
    let status: InvoiceSummary["status"];
    if (outstanding.isZero() || outstanding.isNegative()) {
      status = "paid";
    } else if (inv.paid.isZero()) {
      status = "unpaid";
    } else {
      status = "partial";
    }

    invoicesIndex.push({
      invoice_id: inv.id,
      invoice_number: inv.number,
      series: inv.series,
      year: inv.year,
      issue_date: inv.date,
      total: inv.total.toFixed(2),
      amount_paid: inv.paid.toFixed(2),
      amount_outstanding: outstanding.toFixed(2),
      counterparty: inv.counterparty,
      status,
      document_type: inv.documentType,
      linked_invoice_id: inv.linkedInvoiceId,
    });
  }

  // Sort by date descending
  invoicesIndex.sort(
    (a, b) =>
      new Date(b.issue_date).getTime() - new Date(a.issue_date).getTime()
  );

  // Calculate pending payments (only for current year invoices)
  const pendingPayments: PendingPayment[] = [];
  let totalPending = new Decimal(0);
  const today = new Date();

  for (const inv of currentYearInvoices.values()) {
    const pending = inv.total.minus(inv.paid);
    if (pending.greaterThan(0)) {
      const issueDate = new Date(inv.date);
      const daysOverdue =
        Math.floor(
          (today.getTime() - issueDate.getTime()) / (1000 * 60 * 60 * 24)
        ) - 30;

      pendingPayments.push({
        invoice_id: inv.id,
        invoice_number: inv.number,
        counterparty: inv.counterparty,
        total: inv.total.toFixed(2),
        amount_paid: inv.paid.toFixed(2),
        amount_pending: pending.toFixed(2),
        days_overdue: Math.max(0, daysOverdue),
        issue_date: inv.date,
      });

      totalPending = totalPending.plus(pending);
    }
  }

  // Sort by days overdue (descending)
  pendingPayments.sort((a, b) => b.days_overdue - a.days_overdue);

  // Calculate ledger hash
  const ledgerContent = existsSync(LEDGER_PATH)
    ? readFileSync(LEDGER_PATH, "utf-8")
    : "";
  const ledgerHash = createHash("sha256")
    .update(ledgerContent)
    .digest("hex")
    .substring(0, 16);

  const state: DerivedState = {
    ytd_invoiced: ytdInvoiced.toFixed(2),
    ytd_collected: ytdCollected.toFixed(2),
    current_year: currentYear,
    last_invoice_number: lastInvoiceNumber,
    last_invoice_date: lastInvoiceDate,
    invoices_count: currentYearInvoices.size,
    last_number_by_series: lastNumberBySeries,
    invoices_index: invoicesIndex,
    pending_payments: pendingPayments,
    total_pending: totalPending.toFixed(2),
    inps_paid_ytd: inpsPaidYtd.toFixed(2),
    tax_paid_ytd: taxPaidYtd.toFixed(2),
    state_generated_at: new Date().toISOString(),
    ledger_hash: ledgerHash,
    ledger_event_count: events.length,
  };

  // Save state
  const stateDir = STATE_PATH.substring(0, STATE_PATH.lastIndexOf("/"));
  if (!existsSync(stateDir)) {
    mkdirSync(stateDir, { recursive: true });
  }
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));

  // Generate dashboard
  generateDashboard(state);

  return state;
}

/**
 * Generate human-readable dashboard
 *
 * Threshold values and revenue basis come from the Policy API (rulepack).
 * We keep both ytd_invoiced and ytd_collected in state, then select the basis
 * at display time to avoid hardcoding legal assumptions.
 */
function generateDashboard(state: DerivedState): void {
  const thresholdPolicy = getThresholdPolicy("lenient");
  const thresholdBasis = thresholdPolicy.revenueBasis;
  const softCap = thresholdPolicy.softCap;
  const hardCap = thresholdPolicy.hardCap;

  // Use the correct YTD value based on profile setting
  const ytdForThresholds =
    thresholdBasis === "collected"
      ? parseFloat(state.ytd_collected)
      : parseFloat(state.ytd_invoiced);

  const basisLabel = thresholdBasis === "collected" ? "collected" : "invoiced";
  const policyWarnings =
    thresholdPolicy.warnings.length > 0
      ? `\n\nPolicy warnings: ${thresholdPolicy.warnings
          .map((w) => `[${w.code}] ${w.message}`)
          .join("; ")}`
      : "";

  const dashboard = `# Geminiano Dashboard

Generated: ${state.state_generated_at}

## Revenue (${state.current_year})

| Metric | Amount |
|--------|--------|
| YTD Invoiced | €${formatMoney(state.ytd_invoiced)} |
| YTD Collected | €${formatMoney(state.ytd_collected)} |
| Pending | €${formatMoney(state.total_pending)} |

## Thresholds (based on ${basisLabel} revenue)

- Soft Cap (€${formatMoney(softCap.toFixed(2))}): ${
    ytdForThresholds > softCap
      ? "⚠️ EXCEEDED"
      : `€${formatMoney((softCap - ytdForThresholds).toFixed(2))} remaining`
  }
- Hard Cap (€${formatMoney(hardCap.toFixed(2))}): ${
    ytdForThresholds > hardCap
      ? "🚨 EXCEEDED"
      : `€${formatMoney((hardCap - ytdForThresholds).toFixed(2))} remaining`
  }
${policyWarnings}

## Invoices

- Total: ${state.invoices_count}
- Last: #${state.last_invoice_number}/${state.current_year}
- Next: #${state.last_invoice_number + 1}/${state.current_year}

## Pending Payments

${
  state.pending_payments.length === 0
    ? "No pending payments! 🎉"
    : state.pending_payments
        .map(
          (p) =>
            `- **${p.counterparty}** (#${p.invoice_number}): €${formatMoney(
              p.amount_pending
            )}${p.days_overdue > 0 ? ` (${p.days_overdue} days overdue)` : ""}`
        )
        .join("\n")
}

## Taxes & Contributions

| Payment | Amount |
|---------|--------|
| INPS Paid YTD | €${formatMoney(state.inps_paid_ytd)} |
| Tax Paid YTD | €${formatMoney(state.tax_paid_ytd)} |

---
Ledger: ${state.ledger_event_count} events | Hash: ${state.ledger_hash}
`;

  writeFileSync(DASHBOARD_PATH, dashboard);
}

function formatMoney(amount: string): string {
  const num = parseFloat(amount);
  return num.toLocaleString("it-IT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
