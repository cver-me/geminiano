/**
 * Client Management
 * 
 * CRUD operations and import for clients database.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import type { Client, ClientsDatabase } from "../types/index";
import { CLIENTS_PATH } from "../config/paths";

// ─────────────────────────────────────────────────────────────────────────────
// CORE DATABASE OPERATIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Load existing clients database
 */
export function loadClients(): ClientsDatabase {
  if (!existsSync(CLIENTS_PATH)) {
    return { clients: [] };
  }
  const content = readFileSync(CLIENTS_PATH, "utf-8").trim();
  if (!content || content === "") {
    return { clients: [] };
  }
  try {
    return JSON.parse(content) as ClientsDatabase;
  } catch {
    return { clients: [] };
  }
}

/**
 * Save clients database
 */
export function saveClients(db: ClientsDatabase): void {
  writeFileSync(CLIENTS_PATH, JSON.stringify(db, null, 2));
}

/**
 * Generate a unique client ID
 */
function generateClientId(db: ClientsDatabase): string {
  const maxId = db.clients.reduce((max, c) => {
    const num = parseInt(c.id.replace("client_", ""), 10);
    return num > max ? num : max;
  }, 0);
  return `client_${String(maxId + 1).padStart(3, "0")}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// FIND OPERATIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Find client by VAT ID or name (exact match)
 */
export function findClient(db: ClientsDatabase, vatId?: string, name?: string): Client | null {
  if (vatId) {
    const found = db.clients.find(c => c.vat_id === vatId);
    if (found) return found;
  }
  if (name) {
    const normalizedName = name.toLowerCase().trim();
    return db.clients.find(c => c.name.toLowerCase().trim() === normalizedName) || null;
  }
  return null;
}

/**
 * Find client by ID
 */
export function findClientById(db: ClientsDatabase, id: string): Client | null {
  return db.clients.find(c => c.id === id) || null;
}

/**
 * Search clients (fuzzy contains on name, vat_id, codice_fiscale)
 */
export function searchClients(
  db: ClientsDatabase,
  query: string,
  limit: number = 10
): Client[] {
  const normalizedQuery = query.toLowerCase().trim();
  if (!normalizedQuery) {
    return db.clients.slice(0, limit);
  }

  const results: Client[] = [];
  
  for (const client of db.clients) {
    const matchesName = client.name.toLowerCase().includes(normalizedQuery);
    const matchesVat = client.vat_id?.toLowerCase().includes(normalizedQuery);
    const matchesCf = client.codice_fiscale?.toLowerCase().includes(normalizedQuery);
    
    if (matchesName || matchesVat || matchesCf) {
      results.push(client);
      if (results.length >= limit) break;
    }
  }
  
  return results;
}

/**
 * List all clients with optional pagination
 */
export function listClients(db: ClientsDatabase, offset: number = 0, limit: number = 50): {
  clients: Client[];
  total: number;
  offset: number;
  limit: number;
} {
  return {
    clients: db.clients.slice(offset, offset + limit),
    total: db.clients.length,
    offset,
    limit,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// WRITE OPERATIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Add or update a client
 */
export function upsertClient(
  db: ClientsDatabase,
  client: Omit<Client, "id" | "created_at">
): { client: Client; isNew: boolean } {
  // Check if client exists by VAT ID or name
  const existing = findClient(db, client.vat_id || undefined, client.name);
  
  if (existing) {
    // Update existing client
    Object.assign(existing, client);
    return { client: existing, isNew: false };
  }
  
  // Create new client
  const newClient: Client = {
    id: generateClientId(db),
    ...client,
    created_at: new Date().toISOString(),
  };
  db.clients.push(newClient);
  return { client: newClient, isNew: true };
}

/**
 * Delete a client by ID
 */
export function deleteClient(db: ClientsDatabase, clientId: string): { success: boolean; error: string | null } {
  const index = db.clients.findIndex(c => c.id === clientId);
  
  if (index === -1) {
    return { success: false, error: `Client not found: ${clientId}` };
  }
  
  db.clients.splice(index, 1);
  saveClients(db);
  
  return { success: true, error: null };
}

// ─────────────────────────────────────────────────────────────────────────────
// IMPORT HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse CSV row (handles quoted fields)
 */
function parseCSVRow(row: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  
  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parse CSV content and extract clients
 */
function parseCSVClients(lines: string[]): {
  clients: Array<Omit<Client, "id" | "created_at">>;
  errors: string[];
} {
  if (lines.length < 2) {
    return { clients: [], errors: ["CSV must have header and at least one data row"] };
  }
  
  // Parse header
  const header = parseCSVRow(lines[0]).map(h => h.toLowerCase().replace(/\s+/g, "_"));
  
  // Map column names
  const colMap: Record<string, number> = {};
  header.forEach((col, idx) => {
    colMap[col] = idx;
  });
  
  // Helper to get column value
  const getCol = (row: string[], ...names: string[]): string | null => {
    for (const name of names) {
      if (colMap[name] !== undefined && row[colMap[name]]) {
        return row[colMap[name]];
      }
    }
    return null;
  };
  
  const clients: Array<Omit<Client, "id" | "created_at">> = [];
  const errors: string[] = [];
  
  // Process data rows
  for (let i = 1; i < lines.length; i++) {
    const row = parseCSVRow(lines[i]);
    
    const name = getCol(row, "name", "nome", "ragione_sociale", "denominazione");
    if (!name) {
      errors.push(`Row ${i + 1}: Missing name`);
      continue;
    }
    
    clients.push({
      name,
      vat_id: getCol(row, "vat_id", "partita_iva", "p_iva", "piva"),
      codice_fiscale: getCol(row, "codice_fiscale", "cf"),
      pec: getCol(row, "pec"),
      sdi_code: getCol(row, "sdi_code", "codice_destinatario", "sdi") || "0000000",
      address: {
        via: getCol(row, "via", "indirizzo", "address") || "",
        cap: getCol(row, "cap", "postal_code", "zip") || "",
        comune: getCol(row, "comune", "citta", "city") || "",
        provincia: getCol(row, "provincia", "prov") || "",
        nazione: getCol(row, "nazione", "country") || "IT",
      },
      contact_email: getCol(row, "email", "contact_email", "mail"),
      notes: getCol(row, "notes", "note"),
    });
  }
  
  return { clients, errors };
}

// ─────────────────────────────────────────────────────────────────────────────
// IMPORT OPERATIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Import clients from CSV content (string)
 */
export function importClientsFromCSVContent(csvContent: string): { added: number; updated: number; errors: string[] } {
  const lines = csvContent.split("\n").filter(line => line.trim());
  const { clients: parsedClients, errors } = parseCSVClients(lines);
  
  const db = loadClients();
  let added = 0;
  let updated = 0;
  
  for (const client of parsedClients) {
    const result = upsertClient(db, client);
    if (result.isNew) {
      added++;
    } else {
      updated++;
    }
  }
  
  saveClients(db);
  return { added, updated, errors };
}

/**
 * Import clients from CSV file path
 */
export function importClientsFromCSV(csvPath: string): { added: number; updated: number; errors: string[] } {
  const content = readFileSync(csvPath, "utf-8");
  return importClientsFromCSVContent(content);
}

/**
 * Import clients from JSON content (string or array)
 */
export function importClientsFromJSONContent(jsonContent: string | Array<Partial<Client>>): { added: number; updated: number; errors: string[] } {
  const data = typeof jsonContent === "string" 
    ? JSON.parse(jsonContent) as Array<Partial<Client>>
    : jsonContent;
  
  const db = loadClients();
  let added = 0;
  let updated = 0;
  const errors: string[] = [];
  
  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    
    if (!item.name) {
      errors.push(`Item ${i + 1}: Missing name`);
      continue;
    }
    
    const client: Omit<Client, "id" | "created_at"> = {
      name: item.name,
      vat_id: item.vat_id || null,
      codice_fiscale: item.codice_fiscale || null,
      pec: item.pec || null,
      sdi_code: item.sdi_code || "0000000",
      address: item.address || {
        via: "",
        cap: "",
        comune: "",
        provincia: "",
        nazione: "IT",
      },
      contact_email: item.contact_email || null,
      notes: item.notes || null,
    };
    
    const result = upsertClient(db, client);
    if (result.isNew) {
      added++;
    } else {
      updated++;
    }
  }
  
  saveClients(db);
  return { added, updated, errors };
}

/**
 * Import clients from JSON file path
 */
export function importClientsFromJSON(jsonPath: string): { added: number; updated: number; errors: string[] } {
  const content = readFileSync(jsonPath, "utf-8");
  return importClientsFromJSONContent(content);
}
