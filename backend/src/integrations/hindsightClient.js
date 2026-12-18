import { env } from "../config/env.js";

export function patientBankId(tenantId, patientId) {
  return `medrecall_t_${tenantId}_p_${patientId}`;
}

export function institutionalBankId(tenantId) {
  return `medrecall_t_${tenantId}_institutional`;
}

export class HindsightHttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "HindsightHttpError";
    this.status = status;
  }
}

export class HindsightGateway {
  constructor({
    baseUrl = env.hindsightBaseUrl,
    apiKey = env.hindsightApiKey,
    timeoutMs = env.hindsightTimeoutMs,
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
  }

  _headers() {
    const headers = { "Content-Type": "application/json" };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  async _request(path, options = {}) {
    const resp = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: { ...this._headers(), ...(options.headers || {}) },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      throw new HindsightHttpError(
        resp.status,
        `Hindsight HTTP ${resp.status}: ${body.slice(0, 200)}`
      );
    }
    return resp.json().catch(() => ({}));
  }

  async checkHealth() {
    try {
      const resp = await fetch(`${this.baseUrl}/health`, {
        method: "GET",
        headers: this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {},
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      return resp.ok ? "ok" : "unavailable";
    } catch {
      return "unavailable";
    }
  }

  async ensureBank(bankId, name, mission) {
    await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}`, {
      method: "PUT",
      body: JSON.stringify({ name, mission }),
    });
    return bankId;
  }

  async ensurePatientBank(tenantId, patientId) {
    const bankId = patientBankId(tenantId, patientId);
    return this.ensureBank(
      bankId,
      `MedRecall Patient ${patientId}`,
      "Store verified chronological medication experiences and source identifiers for one patient."
    );
  }

  async ensureTenantBank(tenantId) {
    const bankId = institutionalBankId(tenantId);
    return this.ensureBank(
      bankId,
      `MedRecall Institution ${tenantId}`,
      "Store approved de-identified medication safety signals for institutional review."
    );
  }

  async retainPatientExperience(tenantId, patientId, { documentId, content, metadata }) {
    const bankId = await this.ensurePatientBank(tenantId, patientId);
    const result = await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}/memories`, {
      method: "POST",
      body: JSON.stringify({
        items: [
          {
            content,
            document_id: documentId,
            metadata,
          },
        ],
      }),
    });
    return {
      bankId,
      documentRef: result?.document_id || result?.id || documentId,
    };
  }

  async reconcilePatientMemory(tenantId, patientId, { documentId, content, metadata }) {
    return this.retainPatientExperience(tenantId, patientId, {
      documentId,
      content,
      metadata: { ...metadata, reconciled: true },
    });
  }

  async retainInstitutionalSignal(tenantId, { documentId, content, metadata }) {
    const bankId = await this.ensureTenantBank(tenantId);
    const result = await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}/memories`, {
      method: "POST",
      body: JSON.stringify({
        items: [
          {
            content,
            document_id: documentId,
            metadata,
          },
        ],
      }),
    });
    return {
      bankId,
      documentRef: result?.document_id || result?.id || documentId,
    };
  }

  async recallPatient(tenantId, patientId, { query, activeIngredient, limit = 10 }) {
    const bankId = patientBankId(tenantId, patientId);
    try {
      const data = await this._request(
        `/v1/default/banks/${encodeURIComponent(bankId)}/memories/recall`,
        {
          method: "POST",
          body: JSON.stringify({
            query: `${activeIngredient} ${query}`.trim(),
            max_tokens: 1500,
            limit,
          }),
        }
      );
      const rawItems = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data?.memories)
          ? data.memories
          : [];
      const items = rawItems.slice(0, limit).map((item) => ({
        text: item.text || item.content || "",
        metadata: item.metadata || {},
        documentId: item.document_id || item.metadata?.source_incident_id || null,
        score: item.score ?? null,
      }));
      return {
        memoryStatus: items.length > 0 ? "SUCCESS" : "EMPTY",
        items,
        error: null,
      };
    } catch (err) {
      // A 404 bank-not-found means no memories have ever been retained for this patient yet.
      if (err instanceof HindsightHttpError && err.status === 404) {
        return {
          memoryStatus: "EMPTY",
          items: [],
          error: null,
        };
      }
      return {
        memoryStatus: "UNAVAILABLE",
        items: [],
        error: err?.message || "Hindsight service unavailable",
      };
    }
  }

  async reflectPatient(tenantId, patientId, { query }) {
    const bankId = patientBankId(tenantId, patientId);
    try {
      const data = await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}/reflect`, {
        method: "POST",
        body: JSON.stringify({
          query,
          budget: "low",
          include: { facts: {} },
        }),
      });
      return {
        status: "ok",
        summary: data?.text || data?.answer || "",
        basedOn: Array.isArray(data?.based_on) ? data.based_on : [],
      };
    } catch {
      return { status: "unavailable", summary: "", basedOn: [] };
    }
  }
}
