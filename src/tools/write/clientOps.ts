/**
 * Client Write Tools
 *
 * Tools for creating, updating, and deleting clients.
 */

import { wrapToolOutput } from "../../harness/toolWrapper";
import type { Client, ToolOutput } from "../../types/index";
import {
  loadClients,
  saveClients,
  upsertClient,
  deleteClient,
  importClientsFromCSVContent,
  importClientsFromJSONContent,
} from "../../ingest/clients";

export interface ClientUpsertInput {
  name: string;
  vat_id?: string | null;
  codice_fiscale?: string | null;
  pec?: string | null;
  sdi_code?: string;
  address?: {
    via?: string;
    cap?: string;
    comune?: string;
    provincia?: string;
    nazione?: string;
  };
  contact_email?: string | null;
  notes?: string | null;
}

export interface ClientUpsertResult extends ToolOutput {
  success: boolean;
  client: Client | null;
  is_new: boolean;
  error: string | null;
}

export interface ClientDeleteResult extends ToolOutput {
  success: boolean;
  client_id: string;
  error: string | null;
}

export interface ClientsImportResult extends ToolOutput {
  success: boolean;
  added: number;
  updated: number;
  errors: string[];
}

/**
 * Create or update a client
 */
export function clientUpsert(input: ClientUpsertInput): ClientUpsertResult {
  try {
    const db = loadClients();
    
    const clientData: Omit<Client, "id" | "created_at"> = {
      name: input.name,
      vat_id: input.vat_id ?? null,
      codice_fiscale: input.codice_fiscale ?? null,
      pec: input.pec ?? null,
      sdi_code: input.sdi_code ?? "0000000",
      address: {
        via: input.address?.via ?? "",
        cap: input.address?.cap ?? "",
        comune: input.address?.comune ?? "",
        provincia: input.address?.provincia ?? "",
        nazione: input.address?.nazione ?? "IT",
      },
      contact_email: input.contact_email ?? null,
      notes: input.notes ?? null,
    };
    
    const result = upsertClient(db, clientData);
    saveClients(db);
    
    return wrapToolOutput("client_upsert", { name: input.name }, {
      success: true,
      client: result.client,
      is_new: result.isNew,
      error: null,
    });
  } catch (error) {
    return wrapToolOutput("client_upsert", { name: input.name }, {
      success: false,
      client: null,
      is_new: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Delete a client by ID
 */
export function clientDelete(clientId: string): ClientDeleteResult {
  const db = loadClients();
  const result = deleteClient(db, clientId);
  
  return wrapToolOutput("client_delete", { client_id: clientId }, {
    success: result.success,
    client_id: clientId,
    error: result.error,
  });
}

/**
 * Import clients from CSV content
 */
export function clientsImportCSV(csvContent: string): ClientsImportResult {
  try {
    const result = importClientsFromCSVContent(csvContent);
    
    return wrapToolOutput("clients_import_csv", { content_length: csvContent.length }, {
      success: result.errors.length === 0 || result.added > 0 || result.updated > 0,
      added: result.added,
      updated: result.updated,
      errors: result.errors,
    });
  } catch (error) {
    return wrapToolOutput("clients_import_csv", {}, {
      success: false,
      added: 0,
      updated: 0,
      errors: [error instanceof Error ? error.message : String(error)],
    });
  }
}

/**
 * Import clients from JSON content
 */
export function clientsImportJSON(jsonContent: string | Array<Partial<Client>>): ClientsImportResult {
  try {
    const result = importClientsFromJSONContent(jsonContent);
    
    return wrapToolOutput("clients_import_json", {}, {
      success: result.errors.length === 0 || result.added > 0 || result.updated > 0,
      added: result.added,
      updated: result.updated,
      errors: result.errors,
    });
  } catch (error) {
    return wrapToolOutput("clients_import_json", {}, {
      success: false,
      added: 0,
      updated: 0,
      errors: [error instanceof Error ? error.message : String(error)],
    });
  }
}

