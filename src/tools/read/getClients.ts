/**
 * Client Read Tools
 *
 * Tools for listing and searching clients.
 */

import { wrapToolOutput } from "../../harness/toolWrapper";
import type { Client, ToolOutput } from "../../types/index";
import {
  loadClients,
  listClients,
  searchClients,
  findClientById,
} from "../../ingest/clients";

export interface ClientsListResult extends ToolOutput {
  clients: Client[];
  total: number;
  offset: number;
  limit: number;
}

export interface ClientsSearchResult extends ToolOutput {
  clients: Client[];
  query: string;
  count: number;
}

export interface GetClientResult extends ToolOutput {
  client: Client | null;
  error: string | null;
}

/**
 * List all clients with pagination
 */
export function clientsList(offset: number = 0, limit: number = 50): ClientsListResult {
  const db = loadClients();
  const result = listClients(db, offset, limit);
  return wrapToolOutput("clients_list", { offset, limit }, result);
}

/**
 * Search clients by name, VAT ID, or codice fiscale
 */
export function clientsSearch(query: string, limit: number = 10): ClientsSearchResult {
  const db = loadClients();
  const clients = searchClients(db, query, limit);
  
  const result = {
    clients,
    query,
    count: clients.length,
  };
  return wrapToolOutput("clients_search", { query, limit }, result);
}

/**
 * Get a single client by ID
 */
export function getClient(clientId: string): GetClientResult {
  const db = loadClients();
  const client = findClientById(db, clientId);
  
  const result = {
    client,
    error: client ? null : `Client not found: ${clientId}`,
  };
  return wrapToolOutput("get_client", { client_id: clientId }, result);
}

