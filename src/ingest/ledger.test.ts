/**
 * Ledger Import Idempotency Tests
 *
 * Verifies that importing the same invoice multiple times
 * does not create duplicate INVOICE_FINALIZED events.
 */

import { mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { describe, it, before, beforeEach, after } from "node:test";
import * as assert from "node:assert";

// Minimal FatturaPA XML for testing
const TEST_INVOICE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<FatturaElettronica>
  <FatturaElettronicaHeader>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>12345678901</IdCodice>
        </IdFiscaleIVA>
        <Anagrafica>
          <Denominazione>Test Client SRL</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>Via Test 123</Indirizzo>
        <CAP>00100</CAP>
        <Comune>Roma</Comune>
        <Provincia>RM</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>2025-01-15</Data>
        <Numero>42/2025</Numero>
        <ImportoTotaleDocumento>1500.00</ImportoTotaleDocumento>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>Test service description</Descrizione>
        <Quantita>1.00</Quantita>
        <PrezzoUnitario>1500.00</PrezzoUnitario>
        <PrezzoTotale>1500.00</PrezzoTotale>
        <AliquotaIVA>0.00</AliquotaIVA>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>0.00</AliquotaIVA>
        <Natura>N2.2</Natura>
        <ImponibileImporto>1500.00</ImponibileImporto>
        <Imposta>0.00</Imposta>
      </DatiRiepilogo>
    </DatiBeniServizi>
  </FatturaElettronicaBody>
</FatturaElettronica>`;

// Set up temp directory BEFORE importing mini-cfo modules
const ORIGINAL_CWD = process.cwd();
const TEST_ROOT = join(tmpdir(), `mini-cfo-test-${randomUUID()}`);
const TEST_DATA_DIR = join(TEST_ROOT, "data");
mkdirSync(join(TEST_DATA_DIR, "config"), { recursive: true });
mkdirSync(join(TEST_DATA_DIR, "ledger"), { recursive: true });
mkdirSync(join(TEST_DATA_DIR, "state"), { recursive: true });
writeFileSync(
  join(TEST_DATA_DIR, "config", "clients.json"),
  JSON.stringify({ clients: [] })
);

// Store module references after dynamic import
let importInvoice: (xml: string) => { success: boolean; invoiceId: string | null; errors: string[]; was_duplicate?: boolean };
let LEDGER_PATH: string;

describe("importInvoice idempotency", () => {
  before(async () => {
    // Isolate repo-relative paths by running with a temporary cwd.
    process.chdir(TEST_ROOT);

    const ledgerModule = await import("./ledger.js");
    const pathsModule = await import("../config/paths.js");
    importInvoice = ledgerModule.importInvoice;
    LEDGER_PATH = pathsModule.LEDGER_PATH;
  });

  beforeEach(() => {
    // Reset test data between tests
    try { rmSync(join(TEST_DATA_DIR, "ledger", "journal.csv"), { force: true }); } catch { /* ok */ }
    try { rmSync(join(TEST_DATA_DIR, "state", "state.json"), { force: true }); } catch { /* ok */ }
    try { rmSync(join(TEST_DATA_DIR, "state", "dashboard.md"), { force: true }); } catch { /* ok */ }
    writeFileSync(join(TEST_DATA_DIR, "config", "clients.json"), JSON.stringify({ clients: [] }));
  });

  after(() => {
    // Cleanup temp directory after all tests
    try {
      process.chdir(ORIGINAL_CWD);
      rmSync(TEST_ROOT, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it("should not create duplicate events when importing the same invoice twice", async () => {
    // First import
    const result1 = importInvoice(TEST_INVOICE_XML);
    assert.strictEqual(result1.success, true, "First import should succeed");
    assert.strictEqual(result1.invoiceId, "inv_042_2025", "Should have correct invoice ID");
    assert.strictEqual(result1.was_duplicate, false, "First import should not be a duplicate");

    // Second import of the same invoice
    const result2 = importInvoice(TEST_INVOICE_XML);
    assert.strictEqual(result2.success, true, "Second import should also succeed (idempotent)");
    assert.strictEqual(result2.invoiceId, "inv_042_2025", "Should have same invoice ID");
    assert.strictEqual(result2.was_duplicate, true, "Second import should be marked as duplicate");

    // Verify ledger has only ONE INVOICE_FINALIZED event for this invoice
    const ledgerContent = readFileSync(LEDGER_PATH, "utf-8");
    const lines = ledgerContent.split("\n").filter((l) => l.includes("INVOICE_FINALIZED"));

    assert.strictEqual(
      lines.length,
      1,
      `Should have exactly 1 INVOICE_FINALIZED event, got ${lines.length}`
    );

    // Verify the event has the correct invoice_id
    assert.ok(
      lines[0].includes("inv_042_2025"),
      "Event should contain the correct invoice_id"
    );
  });

  it("should use deterministic event_id for imported invoices", async () => {
    // Import the invoice
    const result = importInvoice(TEST_INVOICE_XML);
    assert.strictEqual(result.success, true);

    // Verify the event_id follows the deterministic pattern
    const ledgerContent = readFileSync(LEDGER_PATH, "utf-8");
    const lines = ledgerContent.split("\n").filter((l) => l.includes("INVOICE_FINALIZED"));

    assert.strictEqual(lines.length, 1);
    assert.ok(
      lines[0].startsWith("evt_import_inv_042_2025"),
      `Event ID should be deterministic (evt_import_inv_XXX_YYYY), got: ${lines[0].substring(0, 30)}`
    );
  });

  it("should allow importing different invoices", async () => {
    // Import first invoice
    const result1 = importInvoice(TEST_INVOICE_XML);
    assert.strictEqual(result1.success, true);
    assert.strictEqual(result1.was_duplicate, false);

    // Create a different invoice (different number)
    const secondInvoiceXml = TEST_INVOICE_XML.replace("42/2025", "43/2025");
    const result2 = importInvoice(secondInvoiceXml);
    assert.strictEqual(result2.success, true);
    assert.strictEqual(result2.invoiceId, "inv_043_2025");
    assert.strictEqual(result2.was_duplicate, false, "Different invoice should not be duplicate");

    // Verify ledger has TWO events
    const ledgerContent = readFileSync(LEDGER_PATH, "utf-8");
    const lines = ledgerContent.split("\n").filter((l) => l.includes("INVOICE_FINALIZED"));

    assert.strictEqual(
      lines.length,
      2,
      `Should have 2 INVOICE_FINALIZED events, got ${lines.length}`
    );
  });
});
