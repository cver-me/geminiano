/**
 * Clients API Route
 *
 * GET: List/search clients
 * POST: Create or update client
 * DELETE: Delete client
 */

import type { Client } from "@/types/index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dynamic import to avoid issues with path resolution
async function getClientOps() {
  const { loadClients, saveClients, searchClients, listClients, upsertClient, deleteClient, findClientById } = await import("@/ingest/clients");
  return { loadClients, saveClients, searchClients, listClients, upsertClient, deleteClient, findClientById };
}

interface ClientsListResponse {
  clients: Client[];
  total: number;
  offset: number;
  limit: number;
  error: string | null;
}

interface ClientResponse {
  success: boolean;
  client: Client | null;
  is_new?: boolean;
  error: string | null;
}

export async function GET(req: Request): Promise<Response> {
  const { searchParams } = new URL(req.url);
  const query = searchParams.get("query");
  const offset = parseInt(searchParams.get("offset") || "0", 10);
  const limit = parseInt(searchParams.get("limit") || "50", 10);
  const id = searchParams.get("id");

  try {
    const ops = await getClientOps();
    const db = ops.loadClients();

    // Get single client by ID
    if (id) {
      const client = ops.findClientById(db, id);
      const response: ClientResponse = {
        success: !!client,
        client,
        error: client ? null : `Client not found: ${id}`,
      };
      return jsonResponse(response);
    }

    // Search clients
    if (query) {
      const clients = ops.searchClients(db, query, limit);
      const response: ClientsListResponse = {
        clients,
        total: clients.length,
        offset: 0,
        limit,
        error: null,
      };
      return jsonResponse(response);
    }

    // List all clients with pagination
    const result = ops.listClients(db, offset, limit);
    const response: ClientsListResponse = {
      ...result,
      error: null,
    };
    return jsonResponse(response);
  } catch (error) {
    return jsonResponse(
      { clients: [], total: 0, offset: 0, limit: 0, error: String(error) },
      500
    );
  }
}

interface ClientCreateRequest {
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

export async function POST(req: Request): Promise<Response> {
  try {
    const body: ClientCreateRequest = await req.json();

    if (!body.name) {
      return jsonResponse(
        { success: false, client: null, error: "Name is required" },
        400
      );
    }

    const ops = await getClientOps();
    const db = ops.loadClients();

    const clientData: Omit<Client, "id" | "created_at"> = {
      name: body.name,
      vat_id: body.vat_id ?? null,
      codice_fiscale: body.codice_fiscale ?? null,
      pec: body.pec ?? null,
      sdi_code: body.sdi_code ?? "0000000",
      address: {
        via: body.address?.via ?? "",
        cap: body.address?.cap ?? "",
        comune: body.address?.comune ?? "",
        provincia: body.address?.provincia ?? "",
        nazione: body.address?.nazione ?? "IT",
      },
      contact_email: body.contact_email ?? null,
      notes: body.notes ?? null,
    };

    const result = ops.upsertClient(db, clientData);
    ops.saveClients(db);

    const response: ClientResponse = {
      success: true,
      client: result.client,
      is_new: result.isNew,
      error: null,
    };
    return jsonResponse(response);
  } catch (error) {
    return jsonResponse(
      { success: false, client: null, error: String(error) },
      500
    );
  }
}

export async function DELETE(req: Request): Promise<Response> {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!id) {
    return jsonResponse(
      { success: false, error: "Client ID is required" },
      400
    );
  }

  try {
    const ops = await getClientOps();
    const db = ops.loadClients();
    const result = ops.deleteClient(db, id);

    return jsonResponse({
      success: result.success,
      client_id: id,
      error: result.error,
    });
  } catch (error) {
    return jsonResponse(
      { success: false, client_id: id, error: String(error) },
      500
    );
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

