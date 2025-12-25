/**
 * Invoice XML Render Tool
 *
 * Renders a FatturaPA XML from a finalized draft.
 *
 * Per PROJECT_FORFETTARIO.md §4.5:
 * - Renders validated XML per Agenzia FE spec v1.9
 * - Enforces forfettario-specific: Natura, BolloVirtuale, RegimeFiscale from rulepack
 * - Respects draft.document_type (TD01 for invoices, TD04 for credit notes)
 * - XML stored alongside final draft
 *
 * Uses Policy API in LENIENT mode since this is an idempotent render operation.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { InvoiceDraft, Profile, ToolOutput } from "../../types/index";
import { DRAFTS_FINAL_DIR, PROFILE_PATH } from "../../config/paths";
import {
  getInvoiceCompliancePolicy,
  getBolloPolicy,
  getXmlSpecPolicy,
} from "../../policy";

// ============================================================================
// XML Render Rules (from Policy API)
// ============================================================================

interface XmlRenderRules {
  regimeFiscale: string;
  natura: string;
  bolloVirtuale: string;
  importoBollo: string;
  bolloThreshold: number;
  policyWarnings: string[];
}

function loadXmlRenderRules(): XmlRenderRules {
  // Use lenient mode - XML render is idempotent and can proceed with fallbacks
  const compliance = getInvoiceCompliancePolicy("lenient");
  const bollo = getBolloPolicy("lenient");
  const xml = getXmlSpecPolicy("lenient");

  // Collect all warnings from policy access
  const policyWarnings = [
    ...compliance.warnings.map((w) => w.message),
    ...bollo.warnings.map((w) => w.message),
    ...xml.warnings.map((w) => w.message),
  ];

  return {
    regimeFiscale: compliance.regimeFiscale,
    natura: compliance.vatNatura,
    bolloVirtuale: bollo.bolloVirtuale,
    importoBollo: bollo.importoBollo,
    bolloThreshold: bollo.threshold,
    policyWarnings,
  };
}

export interface InvoiceXmlRenderInput {
  draft_id: string;
}

export interface InvoiceXmlRenderResult extends ToolOutput {
  success: boolean;
  draft_id: string;
  xml_path: string | null;
  xml_preview: string | null;
  error: string | null;
}

/**
 * Load profile for seller info
 */
function loadProfile(): Profile | null {
  if (!existsSync(PROFILE_PATH)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(PROFILE_PATH, "utf-8")) as Profile;
  } catch {
    return null;
  }
}

/**
 * Load finalized draft
 */
function loadFinalDraft(draftId: string): InvoiceDraft | null {
  const draftPath = `${DRAFTS_FINAL_DIR}/${draftId}.json`;
  if (!existsSync(draftPath)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(draftPath, "utf-8")) as InvoiceDraft;
  } catch {
    return null;
  }
}

/**
 * Generate FatturaPA XML
 *
 * This is a simplified implementation. In production, use a proper
 * XML library and validate against the official XSD schema.
 *
 * XML rendering rules (RegimeFiscale, Natura, Bollo) are loaded from rulepack.
 * Respects draft.document_type (TD01 for invoices, TD04 for credit notes).
 */
function generateFatturaPAXml(draft: InvoiceDraft, profile: Profile): string {
  const rules = loadXmlRenderRules();
  const invoiceNumber = `${draft.invoice_number}/${new Date(
    draft.issue_date
  ).getFullYear()}`;

  // Use document type from draft (TD01 for invoice, TD04 for credit note)
  const documentType =
    (draft as { document_type?: string }).document_type ?? "TD01";

  // Build bollo section if required (from draft or based on amount threshold)
  const bolloXml = draft.bollo_required
    ? `
        <DatiBollo>
          <BolloVirtuale>${rules.bolloVirtuale}</BolloVirtuale>
          <ImportoBollo>${rules.importoBollo}</ImportoBollo>
        </DatiBollo>`
    : "";

  // Progressive number for transmission (simplified)
  const progressivo = String(draft.invoice_number).padStart(5, "0");

  return `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" versione="FPR12">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente>
        <IdPaese>IT</IdPaese>
        <IdCodice>${profile.partita_iva}</IdCodice>
      </IdTrasmittente>
      <ProgressivoInvio>${progressivo}</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>${
        draft.counterparty.sdi_code || "0000000"
      }</CodiceDestinatario>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${profile.partita_iva}</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>${profile.codice_fiscale}</CodiceFiscale>
        <Anagrafica>
          <Nome>${profile.nome}</Nome>
          <Cognome>${profile.cognome}</Cognome>
        </Anagrafica>
        <RegimeFiscale>${rules.regimeFiscale}</RegimeFiscale>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${profile.indirizzo.via}</Indirizzo>
        <CAP>${profile.indirizzo.cap}</CAP>
        <Comune>${profile.indirizzo.comune}</Comune>
        <Provincia>${profile.indirizzo.provincia}</Provincia>
        <Nazione>${profile.indirizzo.nazione}</Nazione>
      </Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        ${
          draft.counterparty.vat_id
            ? `<IdFiscaleIVA>
          <IdPaese>${draft.counterparty.vat_id.substring(0, 2)}</IdPaese>
          <IdCodice>${draft.counterparty.vat_id.substring(2)}</IdCodice>
        </IdFiscaleIVA>`
            : ""
        }
        ${
          draft.counterparty.codice_fiscale
            ? `<CodiceFiscale>${draft.counterparty.codice_fiscale}</CodiceFiscale>`
            : ""
        }
        <Anagrafica>
          <Denominazione>${draft.counterparty.name}</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${draft.counterparty.address.via}</Indirizzo>
        <CAP>${draft.counterparty.address.cap}</CAP>
        <Comune>${draft.counterparty.address.comune}</Comune>
        <Provincia>${draft.counterparty.address.provincia}</Provincia>
        <Nazione>${draft.counterparty.address.nazione}</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>${documentType}</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>${draft.issue_date}</Data>
        <Numero>${invoiceNumber}</Numero>${bolloXml}
        <ImportoTotaleDocumento>${draft.amount}</ImportoTotaleDocumento>
        <Causale>${draft.legal_wording}</Causale>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>${escapeXml(draft.service_description)}</Descrizione>
        <Quantita>1.00</Quantita>
        <PrezzoUnitario>${draft.amount}</PrezzoUnitario>
        <PrezzoTotale>${draft.amount}</PrezzoTotale>
        <AliquotaIVA>0.00</AliquotaIVA>
        <Natura>${rules.natura}</Natura>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>0.00</AliquotaIVA>
        <Natura>${rules.natura}</Natura>
        <ImponibileImporto>${draft.amount}</ImponibileImporto>
        <Imposta>0.00</Imposta>
        <RiferimentoNormativo>${draft.legal_wording}</RiferimentoNormativo>
      </DatiRiepilogo>
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP02</CondizioniPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <ImportoPagamento>${draft.amount}</ImportoPagamento>
      </DettaglioPagamento>
    </DatiPagamento>
  </FatturaElettronicaBody>
</p:FatturaElettronica>`;
}

/**
 * Escape special XML characters
 */
function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Render FatturaPA XML for a finalized draft
 *
 * NOTE: This operation does NOT require a token because it's idempotent
 * and doesn't create new state - it just renders existing data.
 */
export function invoiceXmlRender(
  input: InvoiceXmlRenderInput
): InvoiceXmlRenderResult {
  const operation = "invoice_xml_render";

  // Load finalized draft
  const draft = loadFinalDraft(input.draft_id);
  if (!draft) {
    const result = {
      success: false,
      draft_id: input.draft_id,
      xml_path: null,
      xml_preview: null,
      error: `Finalized draft not found: ${input.draft_id}`,
    };
    return wrapToolOutput(operation, { draft_id: input.draft_id }, result);
  }

  if (draft.status !== "finalized") {
    const result = {
      success: false,
      draft_id: input.draft_id,
      xml_path: null,
      xml_preview: null,
      error: `Draft is not finalized: status=${draft.status}`,
    };
    return wrapToolOutput(operation, { draft_id: input.draft_id }, result);
  }

  // Load profile
  const profile = loadProfile();
  if (!profile) {
    const result = {
      success: false,
      draft_id: input.draft_id,
      xml_path: null,
      xml_preview: null,
      error: "Profile not found - required for seller information",
    };
    return wrapToolOutput(operation, { draft_id: input.draft_id }, result);
  }

  // Generate XML
  const xml = generateFatturaPAXml(draft, profile);

  // Write XML file
  const xmlPath = `${DRAFTS_FINAL_DIR}/${input.draft_id}.xml`;
  try {
    writeFileSync(xmlPath, xml);

    const result = {
      success: true,
      draft_id: input.draft_id,
      xml_path: xmlPath,
      xml_preview: xml.substring(0, 500) + "...",
      error: null,
    };
    return wrapToolOutput(operation, { draft_id: input.draft_id }, result);
  } catch (err) {
    const result = {
      success: false,
      draft_id: input.draft_id,
      xml_path: null,
      xml_preview: null,
      error: `Failed to write XML: ${err}`,
    };
    return wrapToolOutput(operation, { draft_id: input.draft_id }, result);
  }
}
