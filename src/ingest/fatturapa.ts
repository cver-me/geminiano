/**
 * FatturaPA XML Parser
 *
 * Parses Italian electronic invoice XML (FatturaPA format) and extracts
 * the data needed for the ledger.
 *
 * FatturaPA structure (simplified):
 * - FatturaElettronicaHeader
 *   - DatiTrasmissione (transmission data)
 *   - CedentePrestatore (seller = you)
 *   - CessionarioCommittente (buyer = client)
 * - FatturaElettronicaBody
 *   - DatiGenerali
 *     - DatiGeneraliDocumento (invoice number, date, total)
 *   - DatiBeniServizi (line items)
 *   - DatiPagamento (payment terms)
 *
 * Validation rules (Natura, bollo threshold) are loaded from the centralized Policy API.
 */

import { readFileSync } from "node:fs";
import { getBolloPolicy, getInvoiceCompliancePolicy } from "../policy";

export interface ParsedInvoice {
  // Invoice identification
  invoiceNumber: string;
  year: number;
  issueDate: string;

  // Amounts
  totalAmount: string;
  taxableAmount: string;

  // Counterparty (client)
  client: {
    name: string;
    vatId: string | null;
    codiceFiscale: string | null;
    pec: string | null;
    sdiCode: string | null;
    address: {
      via: string;
      cap: string;
      comune: string;
      provincia: string;
      nazione: string;
    };
  };

  // Service description
  description: string;

  // Forfettario-specific
  bolloVirtuale: boolean;
  importoBollo: string | null;
  natura: string; // Must match the rulepack VAT nature for forfettario

  // Raw XML for reference
  rawXml: string;
}

/**
 * Extract text content from an XML element by tag name
 */
function getTagValue(xml: string, tagName: string): string | null {
  const regex = new RegExp(`<${tagName}>([^<]*)</${tagName}>`, "i");
  const match = xml.match(regex);
  return match ? match[1].trim() : null;
}

/**
 * Extract a section of XML by tag name
 */
function getSection(xml: string, tagName: string): string | null {
  const regex = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, "i");
  const match = xml.match(regex);
  return match ? match[0] : null;
}

/**
 * Parse a FatturaPA XML file
 */
export function parseFatturaPA(xmlPath: string): ParsedInvoice {
  const xml = readFileSync(xmlPath, "utf-8");
  return parseFatturaPAContent(xml);
}

/**
 * Parse FatturaPA XML content
 */
export function parseFatturaPAContent(xml: string): ParsedInvoice {
  // Get main sections
  const header = getSection(xml, "FatturaElettronicaHeader");
  const body = getSection(xml, "FatturaElettronicaBody");

  if (!header || !body) {
    throw new Error("Invalid FatturaPA: missing header or body");
  }

  // Parse client (CessionarioCommittente)
  const clientSection = getSection(header, "CessionarioCommittente");
  if (!clientSection) {
    throw new Error("Invalid FatturaPA: missing CessionarioCommittente");
  }

  const clientAnagrafica = getSection(clientSection, "Anagrafica");
  const clientSede = getSection(clientSection, "Sede");
  const clientIdFiscale = getSection(clientSection, "IdFiscaleIVA");

  // Parse invoice data
  const datiGenerali = getSection(body, "DatiGeneraliDocumento");
  if (!datiGenerali) {
    throw new Error("Invalid FatturaPA: missing DatiGeneraliDocumento");
  }

  // Get invoice number - format is usually "X/YYYY" or just "X"
  const numero = getTagValue(datiGenerali, "Numero") || "";
  const data = getTagValue(datiGenerali, "Data") || "";
  const importoTotale = getTagValue(datiGenerali, "ImportoTotaleDocumento");

  // Parse year from date or invoice number
  let year = new Date().getFullYear();
  if (data) {
    year = parseInt(data.substring(0, 4), 10);
  } else if (numero.includes("/")) {
    const parts = numero.split("/");
    year = parseInt(parts[parts.length - 1], 10);
  }

  // Check for bollo
  const datiBollo = getSection(datiGenerali, "DatiBollo");
  const bolloVirtuale = datiBollo
    ? getTagValue(datiBollo, "BolloVirtuale") === "SI"
    : false;
  const importoBollo = datiBollo
    ? getTagValue(datiBollo, "ImportoBollo")
    : null;

  // Get service description from line items
  const datiBeniServizi = getSection(body, "DatiBeniServizi");
  let description = "";
  if (datiBeniServizi) {
    const dettaglioLinee = getSection(datiBeniServizi, "DettaglioLinee");
    if (dettaglioLinee) {
      description = getTagValue(dettaglioLinee, "Descrizione") || "";
    }
  }

  // Get Natura (expected value comes from policy)
  const expectedNatura = getInvoiceCompliancePolicy("lenient").vatNatura;
  let natura = expectedNatura;
  if (datiBeniServizi) {
    const datiRiepilogo = getSection(datiBeniServizi, "DatiRiepilogo");
    if (datiRiepilogo) {
      natura = getTagValue(datiRiepilogo, "Natura") || expectedNatura;
    }
  }

  // Calculate taxable amount (same as total for forfettario)
  const taxableAmount = importoTotale || "0.00";

  return {
    invoiceNumber: numero,
    year,
    issueDate: data,
    totalAmount: importoTotale || "0.00",
    taxableAmount,
    client: {
      name: clientAnagrafica
        ? getTagValue(clientAnagrafica, "Denominazione") ||
          `${getTagValue(clientAnagrafica, "Nome") || ""} ${
            getTagValue(clientAnagrafica, "Cognome") || ""
          }`.trim()
        : "Unknown",
      vatId: clientIdFiscale
        ? `${getTagValue(clientIdFiscale, "IdPaese") || ""}${
            getTagValue(clientIdFiscale, "IdCodice") || ""
          }`
        : null,
      codiceFiscale: getTagValue(clientSection, "CodiceFiscale"),
      pec: null, // Not always in XML
      sdiCode: getTagValue(header, "CodiceDestinatario"),
      address: {
        via: clientSede ? getTagValue(clientSede, "Indirizzo") || "" : "",
        cap: clientSede ? getTagValue(clientSede, "CAP") || "" : "",
        comune: clientSede ? getTagValue(clientSede, "Comune") || "" : "",
        provincia: clientSede ? getTagValue(clientSede, "Provincia") || "" : "",
        nazione: clientSede ? getTagValue(clientSede, "Nazione") || "IT" : "IT",
      },
    },
    description,
    bolloVirtuale,
    importoBollo,
    natura,
    rawXml: xml,
  };
}

/**
 * Validate that the invoice is forfettario-compliant
 *
 * Uses LENIENT policy mode because we're validating EXISTING invoices
 * (imported from SDI). We want to warn about compliance issues but not
 * block the import - the invoice has already been issued.
 *
 * For CREATING new invoices, use invoiceIssue which uses STRICT mode.
 */
export function validateForfettarioInvoice(invoice: ParsedInvoice): string[] {
  const errors: string[] = [];
  const compliance = getInvoiceCompliancePolicy("lenient");
  const bollo = getBolloPolicy("lenient");

  // Check Natura code (from rulepack)
  if (invoice.natura !== compliance.vatNatura) {
    errors.push(
      `Wrong Natura code: ${invoice.natura} (expected ${compliance.vatNatura} for forfettario)`
    );
  }

  // Check bollo if amount > threshold (from rulepack)
  const amount = parseFloat(invoice.totalAmount);
  if (amount > bollo.threshold && !invoice.bolloVirtuale) {
    errors.push(
      `Missing bollo virtuale for invoice > €${bollo.threshold.toFixed(2)}`
    );
  }

  // Check for client identification
  if (!invoice.client.vatId && !invoice.client.codiceFiscale) {
    errors.push("Client must have VAT ID or Codice Fiscale");
  }

  return errors;
}
