/**
 * Tax Payment Tool
 *
 * Records a tax payment (imposta sostitutiva or INPS) in the ledger.
 */

import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { TaxPaymentEvent, InpsPaymentEvent, ToolOutput } from "../../types/index";
import { ledgerAppend } from "./ledgerAppend";

export interface RecordTaxPaymentInput {
  /** Payment amount */
  amount: string;
  /** Payment date (YYYY-MM-DD) */
  payment_date: string;
  /** Tax year the payment applies to */
  tax_year: number;
  /** Type of payment */
  payment_type: "acconto" | "saldo";
  /** F24 reference number (optional) */
  f24_id?: string | null;
  /** Notes (optional) */
  notes?: string | null;
}

export interface RecordInpsPaymentInput {
  /** Payment amount */
  amount: string;
  /** Payment date (YYYY-MM-DD) */
  payment_date: string;
  /** Period covered (e.g., "2024-Q1", "2024-saldo") */
  period: string;
  /** F24 reference number (optional) */
  f24_id?: string | null;
  /** Notes (optional) */
  notes?: string | null;
}

export interface TaxPaymentResult extends ToolOutput {
  success: boolean;
  event_id: string | null;
  amount: string;
  payment_type: string;
  error: string | null;
}

/**
 * Record a substitute tax payment
 */
export function recordTaxPayment(input: RecordTaxPaymentInput): TaxPaymentResult {
  const operation = "record_tax_payment";
  
  // Validate amount
  const amount = new Decimal(input.amount);
  if (amount.isNegative() || amount.isZero()) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: input.payment_type,
      error: "Payment amount must be positive",
    });
  }
  
  // Validate date
  if (!input.payment_date || !/^\d{4}-\d{2}-\d{2}$/.test(input.payment_date)) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: input.payment_type,
      error: "Payment date must be in YYYY-MM-DD format",
    });
  }
  
  // Validate tax year
  const currentYear = new Date().getFullYear();
  if (input.tax_year < 2020 || input.tax_year > currentYear + 1) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: input.payment_type,
      error: `Tax year must be between 2020 and ${currentYear + 1}`,
    });
  }
  
  // Create ledger event
  const eventId = `evt_${randomUUID().slice(0, 8)}`;
  const timestamp = new Date().toISOString();
  
  const eventData: Omit<TaxPaymentEvent, "type" | "event_id" | "timestamp"> = {
    payment_date: input.payment_date,
    amount: amount.toFixed(2),
    tax_year: input.tax_year,
    payment_type: input.payment_type,
    f24_id: input.f24_id ?? null,
  };

  const event: TaxPaymentEvent = {
    type: "TAX_PAYMENT",
    event_id: eventId,
    timestamp,
    ...eventData,
  };

  const result = ledgerAppend({ event });
  if (!result.success) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: input.payment_type,
      error: `Failed to record payment: ${result.error}`,
    });
  }

  return wrapToolOutput(operation, input, {
    success: true,
    event_id: eventId,
    amount: amount.toFixed(2),
    payment_type: input.payment_type,
    error: null,
  });
}

/**
 * Record an INPS contribution payment
 */
export function recordInpsPayment(input: RecordInpsPaymentInput): TaxPaymentResult {
  const operation = "record_inps_payment";
  
  // Validate amount
  const amount = new Decimal(input.amount);
  if (amount.isNegative() || amount.isZero()) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: "INPS",
      error: "Payment amount must be positive",
    });
  }
  
  // Validate date
  if (!input.payment_date || !/^\d{4}-\d{2}-\d{2}$/.test(input.payment_date)) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: "INPS",
      error: "Payment date must be in YYYY-MM-DD format",
    });
  }
  
  // Validate period format
  if (!input.period || !/^\d{4}-(Q[1-4]|acconto|saldo)$/.test(input.period)) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: "INPS",
      error: "Period must be in format YYYY-Q1, YYYY-Q2, YYYY-Q3, YYYY-Q4, YYYY-acconto, or YYYY-saldo",
    });
  }
  
  // Create ledger event
  const eventId = `evt_${randomUUID().slice(0, 8)}`;
  const timestamp = new Date().toISOString();
  
  const eventData: Omit<InpsPaymentEvent, "type" | "event_id" | "timestamp"> = {
    payment_date: input.payment_date,
    amount: amount.toFixed(2),
    period: input.period,
    f24_id: input.f24_id ?? null,
  };

  const event: InpsPaymentEvent = {
    type: "INPS_PAYMENT",
    event_id: eventId,
    timestamp,
    ...eventData,
  };

  const result = ledgerAppend({ event });
  if (!result.success) {
    return wrapToolOutput(operation, input, {
      success: false,
      event_id: null,
      amount: input.amount,
      payment_type: "INPS",
      error: `Failed to record payment: ${result.error}`,
    });
  }

  return wrapToolOutput(operation, input, {
    success: true,
    event_id: eventId,
    amount: amount.toFixed(2),
    payment_type: "INPS",
    error: null,
  });
}

