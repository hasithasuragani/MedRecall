import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { redactPhiText } from "../services/phiRedactor.js";

export function patientBankId(tenantId, patientId) {
  return `medrecall_t_${tenantId}_p_${patientId}`;
}

export function institutionalBankId(tenantId) {
  return `medrecall_t_${tenantId}_institutional`;
}

export function patientScopeTags(tenantId, patientId) {
  return [`tenant:${tenantId}`, `patient:${patientId}`, "scope:patient"];
}

export function institutionalScopeTags(tenantId) {
  return [`tenant:${tenantId}`, "scope:institution"];
}

function sanitizeMetadata(metadata = {}, extra = {}) {
  const merged = { ...(metadata || {}), ...(extra || {}) };
  const out = {};
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === null) continue;
    out[String(k)] = String(v);
  }
  return out;
}

function patientDocPrefix(tenantId, patientId) {
  return `t_${tenantId}_p_${patientId}_`;
}

function unwrapScopedDocId(rawDocId, tenantId, patientId) {
  if (!rawDocId) return null;
  const str = String(rawDocId);
  const prefix = patientDocPrefix(tenantId, patientId);
  return str.startsWith(prefix) ? str.slice(prefix.length) : str;
}

function itemMatchesPatientScope(item, tenantId, patientId) {
  const requiredTags = patientScopeTags(tenantId, patientId);
  const itemTags = Array.isArray(item?.tags) ? item.tags : [];
  if (!requiredTags.every((t) => itemTags.includes(t))) {
    return false;
  }
  const meta = item?.metadata;
  if (meta && typeof meta === "object") {
    if (meta.tenant_id && meta.tenant_id !== tenantId) return false;
    if (meta.patient_id && meta.patient_id !== patientId) return false;
    if (meta.scope && meta.scope !== "PATIENT") return false;
  }
  if (item?.document_id && String(item.document_id).startsWith("inst_")) {
    return false;
  }
  return true;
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
    bankId = env.hindsightBankId,
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.bankId = (bankId || "").trim();
    this._ensuredBanks = new Set();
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
    if (this._ensuredBanks.has(bankId)) {
      return bankId;
    }
    const startedAt = Date.now();
    await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}`, {
      method: "PUT",
      body: JSON.stringify({ name, mission }),
    });
    this._ensuredBanks.add(bankId);
    logger.info("Hindsight bank verified", {
      operation: "HINDSIGHT_BANK_VERIFY",
      bankId,
      status: "SUCCESS",
      latencyMs: Date.now() - startedAt,
    });
    return bankId;
  }

  async verifyConfiguredBank() {
    if (!this.bankId) {
      return { bankId: null, health: await this.checkHealth(), mode: "per_patient_bank" };
    }
    await this.ensureBank(
      this.bankId,
      this.bankId,
      "MedRecall clinical memory bank storing source-grounded, tag-isolated patient medication experiences and de-identified institutional signals."
    );
    return { bankId: this.bankId, health: await this.checkHealth(), mode: "shared_bank_tagged" };
  }

  async ensurePatientBank(tenantId, patientId) {
    if (this.bankId) {
      await this.verifyConfiguredBank();
      return this.bankId;
    }
    const bankId = patientBankId(tenantId, patientId);
    return this.ensureBank(
      bankId,
      `MedRecall Patient ${patientId}`,
      "Store verified chronological medication experiences and source identifiers for one patient."
    );
  }

  async ensureTenantBank(tenantId) {
    if (this.bankId) {
      await this.verifyConfiguredBank();
      return this.bankId;
    }
    const bankId = institutionalBankId(tenantId);
    return this.ensureBank(
      bankId,
      `MedRecall Institution ${tenantId}`,
      "Store approved de-identified medication safety signals for institutional review."
    );
  }

  async retainPatientExperience(tenantId, patientId, { documentId, content, metadata }) {
    const startedAt = Date.now();
    const bankId = await this.ensurePatientBank(tenantId, patientId);
    const safeContent = redactPhiText(content);
    const isSharedBank = Boolean(this.bankId);
    const scopedDocId = isSharedBank
      ? `${patientDocPrefix(tenantId, patientId)}${documentId}`
      : documentId;
    const tags = patientScopeTags(tenantId, patientId);
    const cleanMetadata = sanitizeMetadata(metadata, {
      tenant_id: tenantId,
      patient_id: patientId,
      scope: "PATIENT",
      source_document_id: documentId,
    });

    const item = {
      content: safeContent,
      document_id: scopedDocId,
      metadata: cleanMetadata,
      ...(isSharedBank ? { tags, observation_scopes: [tags] } : {}),
    };

    try {
      const result = await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}/memories`, {
        method: "POST",
        body: JSON.stringify({
          async: false,
          items: [item],
        }),
      });
      const documentRef = result?.document_id || result?.id || scopedDocId;
      logger.info("Hindsight retain patient memory completed", {
        operation: "HINDSIGHT_RETAIN",
        bankId,
        tenantRef: tenantId,
        patientRef: patientId,
        documentRef,
        status: "SUCCESS",
        latencyMs: Date.now() - startedAt,
      });
      return {
        bankId,
        documentRef,
      };
    } catch (err) {
      logger.error("Hindsight retain patient memory failed", {
        operation: "HINDSIGHT_RETAIN",
        bankId,
        tenantRef: tenantId,
        patientRef: patientId,
        documentRef: scopedDocId,
        status: "FAILED",
        latencyMs: Date.now() - startedAt,
        error: err?.message || "Retain failed",
      });
      throw err;
    }
  }

  async reconcilePatientMemory(
    tenantId,
    patientId,
    { documentId, content, metadata, supersededDocumentIds = [] }
  ) {
    const bankId = await this.ensurePatientBank(tenantId, patientId);
    const isSharedBank = Boolean(this.bankId);
    for (const oldDocId of supersededDocumentIds) {
      if (!oldDocId || oldDocId === documentId) continue;
      const effectiveOldDocId = isSharedBank
        ? `${patientDocPrefix(tenantId, patientId)}${oldDocId}`
        : oldDocId;
      try {
        await this._request(
          `/v1/default/banks/${encodeURIComponent(bankId)}/documents/${encodeURIComponent(effectiveOldDocId)}`,
          { method: "DELETE" }
        );
        logger.info("Hindsight superseded document removed", {
          operation: "HINDSIGHT_RECONCILE_DELETE",
          bankId,
          tenantRef: tenantId,
          patientRef: patientId,
          documentRef: effectiveOldDocId,
          status: "SUCCESS",
        });
      } catch (err) {
        if (!(err instanceof HindsightHttpError && (err.status === 404 || err.status === 405))) {
          logger.warn("Hindsight superseded document cleanup failed non-fatally", {
            operation: "HINDSIGHT_RECONCILE_DELETE",
            bankId,
            tenantRef: tenantId,
            patientRef: patientId,
            documentRef: effectiveOldDocId,
            status: "WARN",
            error: err?.message || "Cleanup failed",
          });
        }
      }
    }
    return this.retainPatientExperience(tenantId, patientId, {
      documentId,
      content,
      metadata: { ...metadata, reconciled: "true" },
    });
  }

  async retainInstitutionalSignal(tenantId, { documentId, content, metadata }) {
    const startedAt = Date.now();
    const bankId = await this.ensureTenantBank(tenantId);
    const isSharedBank = Boolean(this.bankId);
    const scopedDocId = isSharedBank ? `inst_t_${tenantId}_${documentId}` : documentId;
    const tags = institutionalScopeTags(tenantId);
    const cleanMetadata = sanitizeMetadata(metadata, {
      tenant_id: tenantId,
      scope: "INSTITUTION",
      source_document_id: documentId,
    });

    try {
      const result = await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}/memories`, {
        method: "POST",
        body: JSON.stringify({
          async: false,
          items: [
            {
              content,
              document_id: scopedDocId,
              metadata: cleanMetadata,
              ...(isSharedBank ? { tags, observation_scopes: [tags] } : {}),
            },
          ],
        }),
      });
      const documentRef = result?.document_id || result?.id || scopedDocId;
      logger.info("Hindsight retain institutional signal completed", {
        operation: "HINDSIGHT_RETAIN_INSTITUTIONAL",
        bankId,
        tenantRef: tenantId,
        documentRef,
        status: "SUCCESS",
        latencyMs: Date.now() - startedAt,
      });
      return {
        bankId,
        documentRef,
      };
    } catch (err) {
      logger.error("Hindsight retain institutional signal failed", {
        operation: "HINDSIGHT_RETAIN_INSTITUTIONAL",
        bankId,
        tenantRef: tenantId,
        documentRef: scopedDocId,
        status: "FAILED",
        latencyMs: Date.now() - startedAt,
        error: err?.message || "Institutional retain failed",
      });
      throw err;
    }
  }

  async recallPatient(tenantId, patientId, { query, activeIngredient, limit = 10 }) {
    const startedAt = Date.now();
    const isSharedBank = Boolean(this.bankId);
    const bankId = isSharedBank ? this.bankId : patientBankId(tenantId, patientId);
    const safeQuery = redactPhiText(`${activeIngredient || ""} ${query || ""}`.trim()) || "verified medication history";
    const body = {
      query: safeQuery,
      max_tokens: 1500,
      ...(isSharedBank
        ? {
            tags: patientScopeTags(tenantId, patientId),
            tags_match: "all_strict",
          }
        : { limit }),
    };

    try {
      const data = await this._request(
        `/v1/default/banks/${encodeURIComponent(bankId)}/memories/recall`,
        {
          method: "POST",
          body: JSON.stringify(body),
        }
      );
      const rawItems = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data?.memories)
          ? data.memories
          : [];
      const scopedItems = isSharedBank
        ? rawItems.filter((item) => itemMatchesPatientScope(item, tenantId, patientId))
        : rawItems;

      const items = scopedItems.slice(0, limit).map((item) => ({
        text: item.text || item.content || "",
        type: item.type || null,
        metadata: item.metadata || {},
        documentId:
          unwrapScopedDocId(item.document_id, tenantId, patientId) ||
          item.metadata?.source_document_id ||
          item.metadata?.source_incident_id ||
          null,
        score: item.scores?.final ?? item.score ?? null,
      }));
      const memoryStatus = items.length > 0 ? "SUCCESS" : "EMPTY";
      logger.info("Hindsight patient recall completed", {
        operation: "HINDSIGHT_RECALL",
        bankId,
        tenantRef: tenantId,
        patientRef: patientId,
        status: memoryStatus,
        resultCount: items.length,
        latencyMs: Date.now() - startedAt,
      });
      return {
        memoryStatus,
        items,
        error: null,
      };
    } catch (err) {
      // A 404 bank-not-found means no memories have ever been retained for this patient yet.
      if (err instanceof HindsightHttpError && err.status === 404) {
        logger.info("Hindsight patient recall bank not yet created", {
          operation: "HINDSIGHT_RECALL",
          bankId,
          tenantRef: tenantId,
          patientRef: patientId,
          status: "EMPTY",
          latencyMs: Date.now() - startedAt,
        });
        return {
          memoryStatus: "EMPTY",
          items: [],
          error: null,
        };
      }
      logger.warn("Hindsight patient recall unavailable", {
        operation: "HINDSIGHT_RECALL",
        bankId,
        tenantRef: tenantId,
        patientRef: patientId,
        status: "UNAVAILABLE",
        latencyMs: Date.now() - startedAt,
        error: err?.message || "Hindsight service unavailable",
      });
      return {
        memoryStatus: "UNAVAILABLE",
        items: [],
        error: err?.message || "Hindsight service unavailable",
      };
    }
  }

  async reflectPatient(tenantId, patientId, { query }) {
    const startedAt = Date.now();
    const isSharedBank = Boolean(this.bankId);
    const bankId = isSharedBank ? this.bankId : patientBankId(tenantId, patientId);
    const safeQuery = redactPhiText(query);
    const body = {
      query: safeQuery,
      budget: "low",
      include: { facts: {} },
      ...(isSharedBank
        ? {
            tags: patientScopeTags(tenantId, patientId),
            tags_match: "all_strict",
          }
        : {}),
    };

    try {
      const data = await this._request(`/v1/default/banks/${encodeURIComponent(bankId)}/reflect`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      const rawBasedOn = Array.isArray(data?.based_on)
        ? data.based_on
        : Array.isArray(data?.based_on?.memories)
          ? data.based_on.memories
          : [];
      const basedOn = rawBasedOn
        .filter((item) => {
          if (!isSharedBank || typeof item === "string") return true;
          return itemMatchesPatientScope(item, tenantId, patientId);
        })
        .map((item) => {
          if (typeof item === "string") return item;
          return {
            ...item,
            document_id: unwrapScopedDocId(item.document_id, tenantId, patientId),
          };
        });

      logger.info("Hindsight patient reflect completed", {
        operation: "HINDSIGHT_REFLECT",
        bankId,
        tenantRef: tenantId,
        patientRef: patientId,
        status: "SUCCESS",
        basedOnCount: basedOn.length,
        latencyMs: Date.now() - startedAt,
      });
      return {
        status: "ok",
        summary: data?.text || data?.answer || "",
        basedOn,
      };
    } catch (err) {
      logger.warn("Hindsight patient reflect unavailable", {
        operation: "HINDSIGHT_REFLECT",
        bankId,
        tenantRef: tenantId,
        patientRef: patientId,
        status: "UNAVAILABLE",
        latencyMs: Date.now() - startedAt,
        error: err?.message || "Reflect failed",
      });
      return { status: "unavailable", summary: "", basedOn: [] };
    }
  }
}
