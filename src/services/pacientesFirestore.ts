import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  where,
  deleteDoc,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../firebase";
import { PacienteRegistro } from "../types";

const PACIENTES_COLLECTION = "pacientes";
const COUNTER_DOC_PATH = "counters/pacientes_seq";
const ESTADOS_VALIDOS = [
  "en_triage",
  "pendiente_urgencias",
  "pendiente_detecto",
  "completado",
  "descartado",
];
const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

/**
 * Recursively removes undefined and NaN values so Firestore never throws
 * on optional properties in nested medical forms.
 */
export function sanitizeForFirestore<T>(input: T): T {
  if (input === null || input === undefined) {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof input === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input as Record<string, any>)) {
      if (v === undefined) continue;
      if (typeof v === "number" && Number.isNaN(v)) continue;
      out[k] = sanitizeForFirestore(v);
    }
    return out as T;
  }
  return input;
}

function clampStr(value: unknown, maxLen: number, fallback = ""): string {
  const s = typeof value === "string" ? value : value == null ? fallback : String(value);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampPacienteStrings(data: Partial<PacienteRegistro>): Partial<PacienteRegistro> {
  const copy: Partial<PacienteRegistro> = { ...data };
  if (copy.identificacionPaciente !== undefined)
    copy.identificacionPaciente = clampStr(copy.identificacionPaciente, 128);
  if (copy.nombre !== undefined) copy.nombre = clampStr(copy.nombre, 200);
  if (copy.apellido !== undefined) copy.apellido = clampStr(copy.apellido, 200);
  if (copy.edadAnos !== undefined) copy.edadAnos = clampStr(copy.edadAnos, 32);
  if (copy.edadMeses !== undefined) copy.edadMeses = clampStr(copy.edadMeses, 32);
  if (copy.categoriaTriageLabel !== undefined)
    copy.categoriaTriageLabel = clampStr(copy.categoriaTriageLabel, 200);
  if (copy.categoriaTriageValidadaLabel !== undefined)
    copy.categoriaTriageValidadaLabel = clampStr(copy.categoriaTriageValidadaLabel, 200);
  if (copy.autorTriage !== undefined) copy.autorTriage = clampStr(copy.autorTriage, 200);
  if (copy.autorUrgencias !== undefined) copy.autorUrgencias = clampStr(copy.autorUrgencias, 200);
  if (copy.autorDetecto !== undefined) copy.autorDetecto = clampStr(copy.autorDetecto, 200);
  if (copy.diagnosticoTriage !== undefined)
    copy.diagnosticoTriage = clampStr(copy.diagnosticoTriage, 4000);
  if (copy.diagnosticoUrgencias !== undefined)
    copy.diagnosticoUrgencias = clampStr(copy.diagnosticoUrgencias, 4000);
  if (copy.diagnosticoDetecto !== undefined)
    copy.diagnosticoDetecto = clampStr(copy.diagnosticoDetecto, 4000);
  if (copy.motivoDescarte !== undefined)
    copy.motivoDescarte = clampStr(copy.motivoDescarte, 2000);
  if (copy.motivoCambioCategoria !== undefined)
    copy.motivoCambioCategoria = clampStr(copy.motivoCambioCategoria, 2000);
  if (copy.motivoCierreAnticipado !== undefined)
    copy.motivoCierreAnticipado = clampStr(copy.motivoCierreAnticipado, 2000);
  return copy;
}

function buildPacientesQuery() {
  return query(
    collection(db, PACIENTES_COLLECTION),
    where("estado", "in", ESTADOS_VALIDOS)
  );
}

export function splitActivosYPapelera(allDocs: PacienteRegistro[]): {
  activos: PacienteRegistro[];
  papelera: (PacienteRegistro & { diasRestantes: number })[];
  alertas: {
    urgencias: { cantidad: number; items: any[] };
    detecto: { cantidad: number; items: any[] };
    laboratorios: { cantidad: number; items: any[] };
    terapias: { cantidad: number; items: any[] };
  };
} {
  const now = Date.now();
  const sorted = [...allDocs].sort((a, b) => (b.fechaCreacion || 0) - (a.fechaCreacion || 0));

  const activos = sorted.filter((p) => !p.enPapelera);
  const papelera = sorted
    .filter((p) => p.enPapelera)
    .map((p) => {
      const transcurrido = now - (p.fechaEliminacion || now);
      const diasRestantes = Math.max(
        0,
        Math.ceil((TEN_DAYS_MS - transcurrido) / (24 * 3600 * 1000))
      );
      return {
        ...p,
        diasRestantes,
      };
    });

  const pendientesUrgencias = activos.filter(
    (p) =>
      !p.fase3Completada &&
      p.estado !== "completado" &&
      p.estado !== "descartado"
  );
  const pendientesDetecto = activos.filter(
    (p) =>
      !p.fase3Completada &&
      (p.estado === "pendiente_detecto" || p.reportadoADetecto)
  );
  const pendientesLaboratorios = activos.filter(
    (p) =>
      !p.fase3Completada &&
      p.estado !== "completado" &&
      p.estado !== "descartado" &&
      p.estadosModulos?.fase1Validada === true &&
      !p.estadosModulos?.laboratoriosCompletado
  );
  const pendientesTerapias = activos.filter(
    (p) =>
      !p.fase3Completada &&
      p.estado !== "completado" &&
      p.estado !== "descartado" &&
      (p.categoriaTriageValidada || p.categoriaTriage) === 3 &&
      !p.estadosModulos?.terapiasCompletado
  );

  const alertas = {
    urgencias: {
      cantidad: pendientesUrgencias.length,
      items: pendientesUrgencias.map((p) => ({
        id: p.id,
        nombre: p.nombre
          ? `${p.nombre} (ID: ${p.identificacionPaciente})`
          : p.identificacionPaciente
          ? `ID: ${p.identificacionPaciente}`
          : "Paciente",
        identificacionPaciente: p.identificacionPaciente || "",
        categoriaTriage: p.categoriaTriageValidada || p.categoriaTriage,
        categoriaTriageLabel:
          p.categoriaTriageValidadaLabel || p.categoriaTriageLabel,
        puntajeTamizaje: p.puntajeTamizaje,
        esperandoDesde: p.timestampPasoFase2 || p.timestampInicio,
        diagnosticoTriage: p.diagnosticoTriage,
      })),
    },
    detecto: {
      cantidad: pendientesDetecto.length,
      items: pendientesDetecto.map((p) => ({
        id: p.id,
        nombre: p.nombre
          ? `${p.nombre} (ID: ${p.identificacionPaciente})`
          : p.identificacionPaciente
          ? `ID: ${p.identificacionPaciente}`
          : "Paciente",
        identificacionPaciente: p.identificacionPaciente || "",
        categoriaTriage: p.categoriaTriageValidada || p.categoriaTriage,
        categoriaTriageLabel:
          p.categoriaTriageValidadaLabel || p.categoriaTriageLabel,
        puntajeTamizaje: p.puntajeTamizaje,
        esperandoDesde: p.timestampPasoFase3 || p.timestampInicio,
        diagnosticoUrgencias: p.diagnosticoUrgencias,
      })),
    },
    laboratorios: {
      cantidad: pendientesLaboratorios.length,
      items: pendientesLaboratorios.map((p) => ({
        id: p.id,
        nombre: p.nombre
          ? `${p.nombre} (ID: ${p.identificacionPaciente})`
          : p.identificacionPaciente
          ? `ID: ${p.identificacionPaciente}`
          : "Paciente",
        identificacionPaciente: p.identificacionPaciente || "",
        categoriaTriage: p.categoriaTriageValidada || p.categoriaTriage,
        categoriaTriageLabel:
          p.categoriaTriageValidadaLabel || p.categoriaTriageLabel,
        esperandoDesde:
          p.tiemposSubmodulos?.timestampValidacionTriage ||
          p.timestampPasoFase2 ||
          p.timestampInicio,
      })),
    },
    terapias: {
      cantidad: pendientesTerapias.length,
      items: pendientesTerapias.map((p) => ({
        id: p.id,
        nombre: p.nombre
          ? `${p.nombre} (ID: ${p.identificacionPaciente})`
          : p.identificacionPaciente
          ? `ID: ${p.identificacionPaciente}`
          : "Paciente",
        identificacionPaciente: p.identificacionPaciente || "",
        categoriaTriage: p.categoriaTriageValidada || p.categoriaTriage,
        categoriaTriageLabel:
          p.categoriaTriageValidadaLabel || p.categoriaTriageLabel,
        esperandoDesde:
          p.tiemposSubmodulos?.timestampValidacionTriage ||
          p.timestampPasoFase2 ||
          p.timestampInicio,
      })),
    },
  };

  return { activos, papelera, alertas };
}

export function subscribePacientesRealtime(
  onUpdate: (allDocs: PacienteRegistro[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const q = buildPacientesQuery();
  return onSnapshot(
    q,
    (snapshot) => {
      const docs = snapshot.docs.map((d) => d.data() as PacienteRegistro);
      onUpdate(docs);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, PACIENTES_COLLECTION);
      } catch (wrapped) {
        console.error(wrapped);
      }
    }
  );
}

export async function listarPacientesOnce(): Promise<PacienteRegistro[]> {
  try {
    const snap = await getDocs(buildPacientesQuery());
    return snap.docs.map((d) => d.data() as PacienteRegistro);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, PACIENTES_COLLECTION);
  }
}

export async function crearPacienteFirestore(
  payload: Partial<PacienteRegistro>
): Promise<PacienteRegistro> {
  const now = Date.now();
  const id = `pac-${now}-${Math.random().toString(36).substring(2, 6)}`;
  const counterRef = doc(db, "counters", "pacientes_seq");
  const pacRef = doc(db, PACIENTES_COLLECTION, id);

  try {
    const nuevo = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const nextSeq = counterSnap.exists()
        ? Number(counterSnap.data().lastSeq || 0) + 1
        : 1;

      const codigo = `HILA-2026-${nextSeq.toString().padStart(3, "0")}`;

      const clamped = clampPacienteStrings(payload);
      const record: PacienteRegistro = sanitizeForFirestore({
        id,
        codigo,
        identificacionPaciente:
          clamped.identificacionPaciente?.trim() || "Sin identificación",
        nombre: clamped.nombre?.trim() || "",
        apellido: clamped.apellido?.trim() || "",
        edadAnos: clamped.edadAnos?.trim() || "",
        edadMeses: clamped.edadMeses?.trim() || "",
        vitalesIngreso: clamped.vitalesIngreso || {},
        fechaCreacion: now,
        faseActual: clamped.faseActual || 1,
        estado: clamped.estado || "en_triage",
        fase1Completada: Boolean(clamped.fase1Completada),
        fase2Completada: Boolean(clamped.fase2Completada),
        fase3Completada: Boolean(clamped.fase3Completada),
        criteriosTamizaje: clamped.criteriosTamizaje || [
          false,
          false,
          false,
          false,
          false,
          false,
          false,
          false,
        ],
        puntajeTamizaje: clamped.puntajeTamizaje ?? 0,
        categoriaTriage: clamped.categoriaTriage || 1,
        categoriaTriageLabel:
          clamped.categoriaTriageLabel || "BAJA POSIBILIDAD DE SEPSIS",
        diagnosticoTriage: clamped.diagnosticoTriage || "",
        autorTriage: clamped.autorTriage || "Triage",
        diagnosticoUrgencias: clamped.diagnosticoUrgencias || "",
        autorUrgencias: clamped.autorUrgencias || "",
        diagnosticoDetecto: clamped.diagnosticoDetecto || "",
        autorDetecto: clamped.autorDetecto || "",
        tiempoFase1Segundos: clamped.tiempoFase1Segundos || 0,
        tiempoFase2Segundos: clamped.tiempoFase2Segundos || 0,
        tiempoFase3Segundos: clamped.tiempoFase3Segundos || 0,
        tiempoTotalSegundos: clamped.tiempoTotalSegundos || 0,
        timestampInicio: clamped.timestampInicio || now,
        timestampPasoFase2: clamped.timestampPasoFase2,
        timestampPasoFase3: clamped.timestampPasoFase3,
        timestampFinalizado: clamped.timestampFinalizado,
        aplicaSepsis: clamped.aplicaSepsis,
        aprobadoUrgencias: clamped.aprobadoUrgencias,
        motivoDescarte: clamped.motivoDescarte,
        formularioEquipoSepsis: clamped.formularioEquipoSepsis,
        categoriaTriageValidada: clamped.categoriaTriageValidada,
        categoriaTriageValidadaLabel: clamped.categoriaTriageValidadaLabel,
        motivoCambioCategoria: clamped.motivoCambioCategoria,
        reportadoADetecto: Boolean(clamped.reportadoADetecto),
        habilitadoCierreAnticipado: Boolean(clamped.habilitadoCierreAnticipado),
        motivoCierreAnticipado: clamped.motivoCierreAnticipado,
        estadosModulos: clamped.estadosModulos || {
          fase1Validada: false,
          checklist1Completado: false,
          laboratoriosCompletado: false,
          anexoCompletado: false,
          vasopresoresCompletado: false,
          terapiasCompletado: false,
        },
        tiemposSubmodulos: clamped.tiemposSubmodulos || {},
        laboratorios: clamped.laboratorios || {},
        anexo2Data: clamped.anexo2Data || {},
        anexo3Data: clamped.anexo3Data || {},
        anexo4Data: clamped.anexo4Data || {},
        vasopresoresData: clamped.vasopresoresData || {},
      });

      tx.set(counterRef, { lastSeq: nextSeq });
      tx.set(pacRef, record);
      return record;
    });

    return nuevo;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${PACIENTES_COLLECTION}/${id}`);
  }
}

export async function actualizarPacienteFirestore(
  id: string,
  patch: Partial<PacienteRegistro>
): Promise<PacienteRegistro> {
  const pacRef = doc(db, PACIENTES_COLLECTION, id);

  try {
    const updated = await runTransaction(db, async (tx) => {
      const snap = await tx.get(pacRef);
      if (!snap.exists()) {
        throw new Error(`Paciente ${id} no encontrado en Firestore`);
      }

      const current = snap.data() as PacienteRegistro;

      const mergedEstados = patch.estadosModulos
        ? {
            fase1Validada: Boolean(current.estadosModulos?.fase1Validada),
            checklist1Completado: Boolean(current.estadosModulos?.checklist1Completado),
            laboratoriosCompletado: Boolean(current.estadosModulos?.laboratoriosCompletado),
            anexoCompletado: Boolean(current.estadosModulos?.anexoCompletado),
            vasopresoresCompletado: Boolean(current.estadosModulos?.vasopresoresCompletado),
            terapiasCompletado: Boolean(current.estadosModulos?.terapiasCompletado),
            ...patch.estadosModulos,
          }
        : current.estadosModulos;

      const mergedTiemposSub = patch.tiemposSubmodulos
        ? {
            ...(current.tiemposSubmodulos || {}),
            ...patch.tiemposSubmodulos,
          }
        : current.tiemposSubmodulos;

      const cleanPatch = sanitizeForFirestore(clampPacienteStrings({ ...patch }));
      delete (cleanPatch as any).diasRestantes;

      const mergedLaboratorios = cleanPatch.laboratorios
        ? {
            ...(current.laboratorios || {}),
            ...cleanPatch.laboratorios,
          }
        : current.laboratorios;

      const merged: PacienteRegistro = sanitizeForFirestore({
        ...current,
        ...cleanPatch,
        laboratorios: mergedLaboratorios,
        estadosModulos: mergedEstados,
        tiemposSubmodulos: mergedTiemposSub,
        id: current.id,
        codigo: current.codigo,
        fechaCreacion: current.fechaCreacion,
      });

      tx.set(pacRef, merged);
      return merged;
    });

    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PACIENTES_COLLECTION}/${id}`);
  }
}

export async function moverAPapeleraFirestore(id: string): Promise<void> {
  await actualizarPacienteFirestore(id, {
    enPapelera: true,
    fechaEliminacion: Date.now(),
  });
}

export async function restaurarPacienteFirestore(id: string): Promise<void> {
  const pacRef = doc(db, PACIENTES_COLLECTION, id);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(pacRef);
      if (!snap.exists()) return;
      const data = { ...(snap.data() as PacienteRegistro) };
      data.enPapelera = false;
      delete data.fechaEliminacion;
      tx.set(pacRef, sanitizeForFirestore(data));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PACIENTES_COLLECTION}/${id}`);
  }
}

export async function purgarPacienteFirestore(id: string): Promise<void> {
  const pacRef = doc(db, PACIENTES_COLLECTION, id);
  try {
    const fotosSnap = await getDocs(
      query(collection(db, PACIENTES_COLLECTION, id, "fotosGases"), where("pacienteId", "==", id))
    );
    for (const fDoc of fotosSnap.docs) {
      await deleteDoc(fDoc.ref);
    }
    await deleteDoc(pacRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${PACIENTES_COLLECTION}/${id}`);
  }
}
