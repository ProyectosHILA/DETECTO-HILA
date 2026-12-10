import React, { useMemo, useState, useEffect } from "react";
import { PacienteRegistro } from "../types";
import {
  construirListaLaboratoriosPorCaso,
  copiarListaLaboratoriosTabla,
  exportarListaLaboratoriosExcelPlano,
  GrupoOrdenHosvital,
} from "../utils/laboratoriosOrdenExport";
import { evaluarPlaquetasHemograma } from "../utils/clinicaGases";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileSpreadsheet,
  FlaskConical,
  HeartPulse,
  Lock,
  Search,
  ShieldCheck,
  Table2,
  Unlock,
  X,
} from "lucide-react";

interface ModalListaLaboratoriosCupsProps {
  pacientes: PacienteRegistro[];
  pacienteInicialId?: string | null;
  tabInicial?: "laboratorios" | "terapias";
  onActualizarPaciente?: (
    id: string,
    patch: Partial<PacienteRegistro>
  ) => Promise<void>;
  onCerrar: () => void;
}

export const ModalListaLaboratoriosCups: React.FC<
  ModalListaLaboratoriosCupsProps
> = ({
  pacientes,
  pacienteInicialId,
  tabInicial = "laboratorios",
  onActualizarPaciente,
  onCerrar,
}) => {
  const [tabActiva, setTabActiva] = useState<"laboratorios" | "terapias">(
    tabInicial
  );
  const [selectedPacienteId, setSelectedPacienteId] = useState<string>(() => {
    if (
      pacienteInicialId &&
      pacientes.some((p) => p.id === pacienteInicialId)
    ) {
      return pacienteInicialId;
    }
    const activo = pacientes.find(
      (p) =>
        !p.fase3Completada &&
        p.estado !== "completado" &&
        p.estado !== "descartado"
    );
    return activo?.id || pacientes[0]?.id || "manual";
  });

  const [categoriaManual, setCategoriaManual] = useState<1 | 2 | 3>(3);
  const [busqueda, setBusqueda] = useState<string>("");
  const [soloMarcados, setSoloMarcados] = useState<boolean>(false);
  const [copiadoOk, setCopiadoOk] = useState<boolean>(false);
  const [errorCopia, setErrorCopia] = useState<string | null>(null);

  // Estado para habilitación manual médica de gases arteriales en TERAPIAS
  const [mostrarFormManual, setMostrarFormManual] = useState<boolean>(false);
  const [motivoManual, setMotivoManual] = useState<string>("");
  const [guardandoAuth, setGuardandoAuth] = useState<boolean>(false);
  const [errorAuth, setErrorAuth] = useState<string | null>(null);
  const [localAuthOverride, setLocalAuthOverride] = useState<
    Record<
      string,
      {
        habilitadoManual: boolean;
        motivo: string;
        fechaHora: string;
      }
    >
  >({});

  const pacienteActual = useMemo(
    () => pacientes.find((p) => p.id === selectedPacienteId) || null,
    [pacientes, selectedPacienteId]
  );

  const autorizacionVigente = useMemo(() => {
    if (pacienteActual?.id && localAuthOverride[pacienteActual.id]) {
      return localAuthOverride[pacienteActual.id];
    }
    return pacienteActual?.laboratorios?.autorizacionGasesArteriales;
  }, [pacienteActual, localAuthOverride]);

  useEffect(() => {
    setMostrarFormManual(false);
    setErrorAuth(null);
    setMotivoManual(autorizacionVigente?.motivo || "");
  }, [selectedPacienteId, tabActiva, autorizacionVigente?.motivo]);

  const categoriaActiva: 1 | 2 | 3 = pacienteActual
    ? pacienteActual.categoriaTriageValidada ||
      pacienteActual.categoriaTriage ||
      1
    : categoriaManual;

  const evalPlaquetas = useMemo(
    () =>
      evaluarPlaquetasHemograma(
        pacienteActual?.laboratorios?.hemograma,
        autorizacionVigente
      ),
    [pacienteActual, autorizacionVigente]
  );

  const filasBase = useMemo(() => {
    const lista = construirListaLaboratoriosPorCaso(
      categoriaActiva,
      pacienteActual?.laboratorios,
      tabActiva as GrupoOrdenHosvital
    );

    if (tabActiva === "terapias") {
      return lista.map((f) => {
        if (f.id !== "gasesPaFiO2") return f;
        if (
          pacienteActual?.laboratorios?.gasesPaFiO2?.resultado ||
          pacienteActual?.laboratorios?.gasesPaFiO2?.checked
        ) {
          return f;
        }
        if (evalPlaquetas.habilitadoPorPlaquetas) {
          return {
            ...f,
            resultadoEstado: `Habilitado (Plaquetas ${evalPlaquetas.plaquetasFormateadas}/µL ≥ 50.000/µL)`,
          };
        }
        if (evalPlaquetas.habilitadoManual) {
          return {
            ...f,
            resultadoEstado: `Habilitado manualmente por médico — Motivo: ${evalPlaquetas.motivoHabilitacionManual}`,
          };
        }
        if (evalPlaquetas.estado === "trombocitopenia") {
          return {
            ...f,
            resultadoEstado: `Bloqueado (${evalPlaquetas.plaquetasFormateadas}/µL < 50.000/µL — requiere habilitación médica con comentario)`,
          };
        }
        return {
          ...f,
          resultadoEstado:
            "Bloqueado (espera resultado de Hemograma ≥ 50.000 plaquetas/µL o habilitación médica con comentario)",
        };
      });
    }

    return lista;
  }, [categoriaActiva, pacienteActual, tabActiva, evalPlaquetas]);

  const filasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return filasBase.filter((f) => {
      if (soloMarcados && !f.solicitadoOValorado) return false;
      if (!q) return true;
      return (
        f.sistema.toLowerCase().includes(q) ||
        f.examen.toLowerCase().includes(q) ||
        f.detalle.toLowerCase().includes(q) ||
        f.resultadoEstado.toLowerCase().includes(q)
      );
    });
  }, [filasBase, busqueda, soloMarcados]);

  const metaExport = {
    codigo: pacienteActual?.codigo || `CAT-${categoriaActiva}`,
    paciente: pacienteActual?.nombre || "Paciente sin nombre",
    identificacion: pacienteActual?.identificacionPaciente || "Sin ID",
    categoria: categoriaActiva,
    grupo: tabActiva as GrupoOrdenHosvital,
  };

  const handleCopiarTabla = async () => {
    setErrorCopia(null);
    try {
      await copiarListaLaboratoriosTabla(filasFiltradas, metaExport);
      setCopiadoOk(true);
      setTimeout(() => setCopiadoOk(false), 3500);
    } catch {
      setErrorCopia(
        "No se pudo copiar automáticamente al portapapeles. Intente exportar en Excel."
      );
    }
  };

  const handleExportarExcel = () => {
    exportarListaLaboratoriosExcelPlano(filasFiltradas, metaExport, pacienteActual);
  };

  const handleGuardarHabilitacionManual = async () => {
    if (!pacienteActual) return;
    const motivoTrim = motivoManual.trim();
    if (motivoTrim.length < 4) {
      setErrorAuth(
        "Debe escribir un comentario clínico explicando por qué habilita los gases arteriales sin el resultado de plaquetas sugerido."
      );
      return;
    }
    setErrorAuth(null);
    setGuardandoAuth(true);
    const fechaBogota = new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date());

    const nuevaAuth = {
      habilitadoManual: true,
      motivo: motivoTrim,
      fechaHora: fechaBogota,
    };

    try {
      setLocalAuthOverride((prev) => ({
        ...prev,
        [pacienteActual.id]: nuevaAuth,
      }));
      if (onActualizarPaciente) {
        await onActualizarPaciente(pacienteActual.id, {
          laboratorios: {
            autorizacionGasesArteriales: nuevaAuth,
          },
        });
      }
      setMostrarFormManual(false);
    } catch (e: any) {
      setErrorAuth(
        e?.message || "No se pudo guardar la habilitación manual de gases arteriales."
      );
    } finally {
      setGuardandoAuth(false);
    }
  };

  const esTerapias = tabActiva === "terapias";

  return (
    <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
      <div className="bg-white border-2 border-[#0b4d6c] rounded-3xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div
          className={`text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
            esTerapias ? "bg-[#0057b8]" : "bg-[#0b4d6c]"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white text-[#0057b8] rounded-xl shadow">
              {esTerapias ? (
                <HeartPulse className="w-5 h-5" />
              ) : (
                <Table2 className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black uppercase tracking-wide">
                {esTerapias
                  ? "TERAPIAS · Listado de Terapias para Ordenar en Hosvital"
                  : "LABORATORIOS · Lista Labs y Exámenes con Columna CUPS"}
              </h3>
              <p className="text-xs text-sky-100">
                {esTerapias
                  ? "Muestras venosas (Lactato sérico), Gases arteriales (PaFiO₂) y Oximetría (SpFiO₂) · Separado de Laboratorios."
                  : "Exámenes de laboratorio clínico, microbiología y monitoreo (excluye muestras venosas y gases arteriales de Terapias)."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCerrar}
            className="bg-white/15 hover:bg-white/25 text-white px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Cerrar</span>
          </button>
        </div>

        {/* Selector dividido TERAPIAS vs LABORATORIOS */}
        <div className="bg-[#0057b8]/10 border-b border-slate-200 px-5 py-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setTabActiva("terapias")}
            className={`flex-1 min-w-[200px] px-4 py-2.5 rounded-xl border-2 text-left flex items-center gap-3 transition-all cursor-pointer ${
              esTerapias
                ? "bg-white border-[#0057b8] shadow-md text-slate-950"
                : "bg-white/60 border-slate-300 text-slate-600 hover:bg-white"
            }`}
          >
            <HeartPulse
              className={`w-5 h-5 shrink-0 ${
                esTerapias ? "text-[#0057b8]" : "text-slate-400"
              }`}
            />
            <div>
              <span className="text-xs font-black uppercase block leading-tight">
                TERAPIAS
              </span>
              <span className="text-[11px] font-semibold text-slate-500 block">
                Muestras venosas (Lactato), Gases arteriales (PaFiO₂) y SpFiO₂
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTabActiva("laboratorios")}
            className={`flex-1 min-w-[200px] px-4 py-2.5 rounded-xl border-2 text-left flex items-center gap-3 transition-all cursor-pointer ${
              !esTerapias
                ? "bg-white border-[#0b4d6c] shadow-md text-slate-950"
                : "bg-white/60 border-slate-300 text-slate-600 hover:bg-white"
            }`}
          >
            <ClipboardList
              className={`w-5 h-5 shrink-0 ${
                !esTerapias ? "text-[#0b4d6c]" : "text-slate-400"
              }`}
            />
            <div>
              <span className="text-xs font-black uppercase block leading-tight">
                LABORATORIOS
              </span>
              <span className="text-[11px] font-semibold text-slate-500 block">
                Procedimientos y servicios de laboratorio (Lista Labs / CUPS)
              </span>
            </div>
          </button>
        </div>

        {/* Controls Bar */}
        <div className="bg-slate-50 border-b border-slate-200 px-5 py-3.5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                Seleccionar Caso / Paciente:
              </label>
              <select
                value={selectedPacienteId}
                onChange={(e) => setSelectedPacienteId(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-teal-600"
              >
                {pacientes.map((p) => {
                  const cat =
                    p.categoriaTriageValidada || p.categoriaTriage || 1;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.codigo} · {p.nombre || "Sin nombre"} (ID:{" "}
                      {p.identificacionPaciente || "N/A"}) — Cat {cat}
                    </option>
                  );
                })}
                <option value="manual">
                  Plantilla por clasificación (sin caso específico)
                </option>
              </select>
            </div>

            {!pacienteActual ? (
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-600 mb-1">
                  Clasificación del protocolo:
                </label>
                <select
                  value={categoriaManual}
                  onChange={(e) =>
                    setCategoriaManual(Number(e.target.value) as 1 | 2 | 3)
                  }
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value={3}>
                    Categoría 3 — Alerta Choque Séptico / DOM
                  </option>
                  <option value={2}>
                    Categoría 2 — Alerta de Sepsis (Sin DOM)
                  </option>
                  <option value={1}>
                    Categoría 1 — Baja Posibilidad (MAMUTTS)
                  </option>
                </select>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-500 block">
                    Clasificación del Caso
                  </span>
                  <span className="font-black text-slate-900">
                    {categoriaActiva === 3
                      ? "Cat 3: Choque Séptico / DOM (Rojo)"
                      : categoriaActiva === 2
                      ? "Cat 2: Alerta de Sepsis (Amarillo)"
                      : "Cat 1: Baja Posibilidad / MAMUTTS (Verde)"}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    categoriaActiva === 3
                      ? "bg-[#ff9999] text-black"
                      : categoriaActiva === 2
                      ? "bg-[#f4b400] text-black"
                      : "bg-[#7ecc61] text-black"
                  }`}
                >
                  {filasFiltradas.length}{" "}
                  {esTerapias ? "elementos" : "exámenes"}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 justify-end">
              <button
                type="button"
                onClick={handleCopiarTabla}
                className="bg-[#0c2340] hover:bg-sky-900 text-white font-black px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 shadow cursor-pointer transition-colors"
              >
                <Copy className="w-4 h-4 text-sky-300" />
                <span>Copiar en Tabla</span>
              </button>
              <button
                type="button"
                onClick={handleExportarExcel}
                className="bg-emerald-700 hover:bg-emerald-600 text-white font-black px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 shadow cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Exportar Excel Plano (.xlsx)</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Filtrar examen, sistema o parámetro..."
                className="w-full bg-white border border-slate-300 rounded-xl pl-8 pr-3 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={soloMarcados}
                  onChange={(e) => setSoloMarcados(e.target.checked)}
                  className="accent-teal-700"
                />
                <span>
                  Mostrar solo los ya marcados/diligenciados en el caso
                </span>
              </label>

              {copiadoOk && (
                <span className="inline-flex items-center gap-1 text-xs font-black text-emerald-800 bg-emerald-100 border border-emerald-300 px-3 py-1 rounded-full">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    ✓ Tabla copiada (lista para pegar en Excel o Word)
                  </span>
                </span>
              )}
              {errorCopia && (
                <span className="text-xs font-bold text-red-700 bg-red-100 border border-red-300 px-3 py-1 rounded-full">
                  {errorCopia}
                </span>
              )}
            </div>
          </div>

          {/* CONTROL DE GASES ARTERIALES EN TERAPIAS (PLAQUETAS HEMOGRAMA + HABILITACIÓN MANUAL CON COMENTARIO) */}
          {esTerapias && pacienteActual && (
            <div className="bg-white border-2 border-[#0057b8]/30 rounded-2xl p-3.5 space-y-2.5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  {evalPlaquetas.habilitadoPorPlaquetas ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : evalPlaquetas.habilitadoManual ? (
                    <ShieldCheck className="w-5 h-5 text-[#0057b8] shrink-0 mt-0.5" />
                  ) : evalPlaquetas.estado === "trombocitopenia" ? (
                    <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  )}

                  <div className="text-xs leading-snug">
                    {evalPlaquetas.habilitadoPorPlaquetas ? (
                      <>
                        <span className="font-black text-emerald-900 block">
                          Gases Arteriales Habilitados — Supera 50.000
                          plaquetas/µL ({evalPlaquetas.plaquetasFormateadas}/µL)
                        </span>
                        <span className="text-emerald-800 font-semibold">
                          El Hemograma completo cumple con el recuento de
                          plaquetas sugerido para ordenar muestras de gases
                          arteriales.
                        </span>
                      </>
                    ) : evalPlaquetas.habilitadoManual ? (
                      <>
                        <span className="font-black text-[#0057b8] block">
                          Gases Arteriales Habilitados Manualmente por Médico
                        </span>
                        <span className="text-slate-700 font-semibold block">
                          Motivo registrado:{" "}
                          <strong className="text-slate-950">
                            {evalPlaquetas.motivoHabilitacionManual}
                          </strong>
                        </span>
                      </>
                    ) : evalPlaquetas.estado === "trombocitopenia" ? (
                      <>
                        <span className="font-black text-red-700 uppercase block">
                          Gases Arteriales Bloqueados · Riesgo de
                          trombocitopenia (
                          {evalPlaquetas.plaquetasFormateadas} plaquetas/µL &lt;
                          50.000/µL)
                        </span>
                        <span className="text-red-900 font-semibold block">
                          Las plaquetas no alcanzaron el recuento sugerido (≥
                          50.000/µL). Si el médico decide ordenar gases
                          arteriales, debe habilitarlos dejando un comentario
                          justificando el motivo.
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-black text-amber-950 block">
                          Gases Arteriales en espera de Hemograma completo (≥
                          50.000 plaquetas/µL)
                        </span>
                        <span className="text-amber-900 font-semibold block">
                          Se habilitan automáticamente al cargar el Hemograma con
                          plaquetas sugeridas; de lo contrario, el médico puede
                          habilitarlos manualmente con un comentario obligatorio.
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {!evalPlaquetas.habilitadoPorPlaquetas && (
                  <button
                    type="button"
                    onClick={() => setMostrarFormManual((v) => !v)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors ${
                      evalPlaquetas.habilitadoManual
                        ? "bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300"
                        : "bg-[#0057b8] hover:bg-blue-700 text-white"
                    }`}
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>
                      {evalPlaquetas.habilitadoManual
                        ? "Editar comentario de habilitación"
                        : "Habilitar gases arteriales manualmente"}
                    </span>
                  </button>
                )}
              </div>

              {mostrarFormManual && !evalPlaquetas.habilitadoPorPlaquetas && (
                <div className="bg-sky-50 border border-sky-300 rounded-xl p-3 space-y-2">
                  <label className="block text-[11px] font-black text-slate-800">
                    Comentario médico obligatorio (indique por qué habilita las
                    muestras de gases arteriales sin el resultado de plaquetas
                    sugerido):
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={motivoManual}
                      onChange={(e) => setMotivoManual(e.target.value)}
                      placeholder="Ej. Compromiso ventilatorio severo; se requiere PaFiO₂ urgente mientras sale reporte definitivo de hemograma..."
                      className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-[#0057b8]"
                    />
                    <button
                      type="button"
                      disabled={guardandoAuth}
                      onClick={handleGuardarHabilitacionManual}
                      className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black px-4 py-2 rounded-xl text-xs cursor-pointer shrink-0"
                    >
                      {guardandoAuth
                        ? "Guardando..."
                        : "Confirmar y Habilitar"}
                    </button>
                  </div>
                  {errorAuth && (
                    <p className="text-[11px] font-bold text-red-700">
                      {errorAuth}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          <div className="border border-slate-300 rounded-2xl overflow-hidden shadow-sm">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className={`text-white font-black uppercase text-[11px] divide-x divide-white/20 ${
                    esTerapias ? "bg-[#0057b8]" : "bg-[#0b4d6c]"
                  }`}
                >
                  <th className="p-2.5 w-10 text-center">#</th>
                  <th className="p-2.5">Sistema / Grupo</th>
                  <th className="p-2.5">
                    {esTerapias
                      ? "Terapia / Muestra Solicitada"
                      : "Examen / Laboratorio Solicitado"}
                  </th>
                  <th className="p-2.5">Parámetros / Detalle</th>
                  <th className="p-2.5 w-24 text-center bg-sky-950">CUPS</th>
                  <th className="p-2.5">Prioridad / Meta</th>
                  <th className="p-2.5">Fecha/Hora</th>
                  <th className="p-2.5">Estado / Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {filasFiltradas.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="p-8 text-center text-slate-400 font-semibold"
                    >
                      No hay elementos que coincidan con el filtro seleccionado.
                    </td>
                  </tr>
                ) : (
                  filasFiltradas.map((f, idx) => (
                    <tr
                      key={f.id}
                      className={`hover:bg-teal-50/40 divide-x divide-slate-200 ${
                        f.solicitadoOValorado ? "bg-emerald-50/30" : ""
                      }`}
                    >
                      <td className="p-2.5 text-center font-mono font-bold text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="p-2.5 font-black text-[#074c5d]">
                        {f.sistema}
                      </td>
                      <td className="p-2.5 font-bold text-slate-900">
                        {f.examen}
                      </td>
                      <td className="p-2.5 text-slate-600">{f.detalle}</td>
                      <td className="p-2.5 text-center font-mono text-slate-400 bg-slate-50">
                        {f.cups || ""}
                      </td>
                      <td className="p-2.5 font-semibold text-slate-800">
                        {f.prioridadMeta}
                      </td>
                      <td className="p-2.5 font-mono text-slate-700">
                        {f.fechaHora || "—"}
                      </td>
                      <td className="p-2.5 font-bold text-slate-900">
                        {f.resultadoEstado}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500 font-semibold mt-3 flex items-center gap-1.5">
            <FlaskConical className="w-3.5 h-3.5 text-teal-700" />
            <span>
              La columna <strong>CUPS</strong> se incluye intencionalmente en
              blanco para diligenciamiento o carga futura de códigos
              institucionales.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
};
