import React, { useState } from "react";
import { VasopresoresData } from "../types";
import {
  calcularOrdenVasopresorPorPeso,
  generarFilasOrdenVasopresores,
} from "../utils/clinicaGases";
import { Check, Copy, Download, Syringe } from "lucide-react";

interface FormularioVasopresoresProps {
  data: VasopresoresData;
  pesoIngresoDefault?: string;
  horaIngresoDefault?: string;
  onChange?: (updated: VasopresoresData) => void;
  soloLectura?: boolean;
}

export const FormularioVasopresores: React.FC<FormularioVasopresoresProps> = ({
  data,
  pesoIngresoDefault = "",
  horaIngresoDefault = "",
  onChange,
  soloLectura = false,
}) => {
  const [copiado, setCopiado] = useState(false);

  const pesoActivoStr =
    (data.pesoKg !== undefined && data.pesoKg !== ""
      ? data.pesoKg
      : pesoIngresoDefault) || "";
  const pesoNum = parseFloat(pesoActivoStr.replace(",", "."));
  const pesoValido = !isNaN(pesoNum) && pesoNum > 0;

  // Método B: 0.3 * peso(kg) = mg en 500 cc
  const mgMetodoB = pesoValido ? (0.3 * pesoNum).toFixed(2) : "";
  // Método A: 0.1 mcg/kg/min = 0.3 * peso ml/hr
  const mlHrMetodoA = pesoValido ? (0.3 * pesoNum).toFixed(2) : "";

  const metodoActivo: "metodo_a" | "metodo_b" =
    data.metodo === "metodo_b" ? "metodo_b" : "metodo_a";

  const filasOrden = generarFilasOrdenVasopresores(
    data.medicamento || "",
    metodoActivo,
    pesoActivoStr
  );

  const ordenMedicaTextoActual =
    filasOrden.length > 0
      ? [
          "Medicamento\tPreparación\tDiluyente\tVelocidad",
          ...filasOrden.map(
            (r) =>
              `${r.medicamento}\t${r.preparacion}\t${r.diluyente}\t${r.velocidad}`
          ),
        ].join("\n")
      : "";

  const update = (patch: Partial<VasopresoresData>) => {
    if (soloLectura || !onChange) return;
    const merged: VasopresoresData = {
      ...data,
      ...patch,
    };
    const calcFinal = calcularOrdenVasopresorPorPeso(
      merged,
      pesoIngresoDefault,
      horaIngresoDefault
    );
    onChange({
      ...merged,
      iniciado: merged.iniciado || "si",
      metodo: calcFinal.metodoActivo,
      diluyente: calcFinal.diluyenteActivo,
      dosisMcgKgMin: merged.dosisMcgKgMin || "0.1",
      velocidadMlHr: calcFinal.velocidadMlHr,
      superficieCorporal: calcFinal.superficieCorporal,
      mgTotalesPreparacion: calcFinal.mgTotales,
      volumenTotalCc: calcFinal.volumenTotalCc,
      hidrocortisonaDosisMg: calcFinal.hidrocortisonaDiaMg,
      ordenMedicaTexto: calcFinal.ordenMedicaTexto,
    });
  };

  const copiarOrden = async () => {
    if (!ordenMedicaTextoActual) return;
    try {
      await navigator.clipboard.writeText(ordenMedicaTextoActual);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const descargarOrdenTxt = () => {
    if (!ordenMedicaTextoActual) return;
    const blob = new Blob([ordenMedicaTextoActual], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Orden_Medica_Vasopresores_${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border-2 border-[#b92b27] rounded-2xl shadow-xl overflow-hidden text-slate-900 font-sans text-xs select-text">
      {/* HEADER ROJO EXACTO A GUÍA DE BOLSILLO PÁG. 9 */}
      <div className="bg-[#c0392b] text-white px-5 py-3.5">
        <h2 className="text-base sm:text-lg font-black uppercase tracking-wide flex items-center gap-2">
          <Syringe className="w-5 h-5 shrink-0" />
          <span>VASOPRESORES POR VENA PERIFÉRICA</span>
        </h2>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {/* SUBTÍTULO ROJO DESTACADO */}
        <p className="text-center text-sm sm:text-base font-black text-[#c0392b]">
          Iniciar TEMPRANO si no hay respuesta hemodinámica al primer bolo de líquidos (10 ml/kg)
        </p>

        {/* TABLA 1: MEDICAMENTO / PRESENTACIÓN / DOSIS / CONSIDERACIÓN */}
        <div className="border border-slate-400 rounded-xl overflow-hidden shadow-sm overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs min-w-[600px]">
            <thead>
              <tr className="bg-[#0b2e59] text-white font-black">
                <th className="p-2.5 border-r border-white/20">Medicamento</th>
                <th className="p-2.5 border-r border-white/20">Presentación</th>
                <th className="p-2.5 border-r border-white/20">Dosis</th>
                <th className="p-2.5">Consideración</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              <tr className="bg-[#fdf0ef]">
                <td className="p-2.5 font-black text-slate-950 border-r border-slate-300">
                  Adrenalina
                </td>
                <td className="p-2.5 font-semibold border-r border-slate-300">Ampolla 1 mg</td>
                <td className="p-2.5 font-bold font-mono border-r border-slate-300">
                  0.05–2 mcg/kg/min
                </td>
                <td className="p-2.5 font-semibold text-slate-900">
                  1ª línea en choque séptico pediátrico
                </td>
              </tr>
              <tr className="bg-white">
                <td className="p-2.5 font-black text-slate-950 border-r border-slate-300">
                  Noradrenalina
                </td>
                <td className="p-2.5 font-semibold border-r border-slate-300">Ampolla 4 mg</td>
                <td className="p-2.5 font-bold font-mono border-r border-slate-300">
                  0.05–2 mcg/kg/min
                </td>
                <td className="p-2.5 font-semibold text-slate-900">
                  Dosis &gt;0.25 mcg/kg/min: agregar hidrocortisona + considerar 2º vasoactivo y acceso venoso central
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* BARRA AZUL OSCURA: DILUCIÓN Y VELOCIDAD DE INFUSIÓN */}
        <div className="bg-[#0b2e59] text-white px-4 py-2.5 rounded-xl font-black uppercase text-sm tracking-wide">
          DILUCIÓN Y VELOCIDAD DE INFUSIÓN
        </div>

        {/* MÉTODO A: CONCENTRACIÓN FIJA */}
        <div className="border-2 border-[#0e7490] rounded-xl overflow-hidden shadow-sm overflow-x-auto">
          <div className="bg-[#e6f6f9] text-[#0e6b83] px-3 py-2 font-black text-xs border-b border-[#0e7490]/40 flex flex-wrap items-center justify-between gap-2">
            <span>MÉTODO A — Concentración fija: 1 mg / 50 cc = 20 mcg/ml</span>
            {pesoValido && (
              <span className="bg-[#0e7490] text-white px-2.5 py-0.5 rounded-full text-[11px] font-mono">
                Peso {pesoNum} kg → 0.1 mcg/kg/min = {mlHrMetodoA} ml/hr
              </span>
            )}
          </div>
          <table className="w-full border-collapse text-left text-xs min-w-[600px]">
            <thead>
              <tr className="bg-[#0e7490] text-white font-black">
                <th className="p-2.5 border-r border-white/20">Medicamento</th>
                <th className="p-2.5 border-r border-white/20">Preparación</th>
                <th className="p-2.5 border-r border-white/20">Diluyente</th>
                <th className="p-2.5">Velocidad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              <tr className="bg-[#eef8fa]">
                <td className="p-2.5 font-black text-slate-950 border-r border-slate-300">
                  Adrenalina
                </td>
                <td className="p-2.5 font-semibold border-r border-slate-300">1 mg en 50 cc</td>
                <td className="p-2.5 font-semibold border-r border-slate-300">SSN 0.9% o DAD 5%</td>
                <td className="p-2.5 font-bold font-mono">
                  0.1 mcg/kg/min = 0.3 ml/kg/hr
                  {pesoValido ? ` (${mlHrMetodoA} ml/hr)` : ""}
                </td>
              </tr>
              <tr className="bg-white">
                <td className="p-2.5 font-black text-slate-950 border-r border-slate-300">
                  Noradrenalina
                </td>
                <td className="p-2.5 font-semibold border-r border-slate-300">1 mg en 50 cc</td>
                <td className="p-2.5 font-semibold border-r border-slate-300">SSN 0.9% o DAD 5%</td>
                <td className="p-2.5 font-bold font-mono">
                  0.1 mcg/kg/min = 0.3 ml/kg/hr
                  {pesoValido ? ` (${mlHrMetodoA} ml/hr)` : ""}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* MÉTODO B: FÓRMULA POR PESO */}
        <div className="border-2 border-[#e0a800] rounded-xl overflow-hidden shadow-sm overflow-x-auto">
          <div className="bg-[#fef7dc] text-[#926200] px-3 py-2 font-black text-xs border-b border-[#e0a800]/50 flex flex-wrap items-center justify-between gap-2">
            <span>MÉTODO B — Fórmula por peso: 0.3 × peso(kg) mg / 500 cc</span>
            {pesoValido && (
              <span className="bg-[#e0a800] text-slate-950 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-black">
                Cálculo automático: 0.3 × {pesoNum} kg = {mgMetodoB} mg/500cc
              </span>
            )}
          </div>
          <table className="w-full border-collapse text-left text-xs min-w-[600px]">
            <thead>
              <tr className="bg-[#f4b400] text-slate-950 font-black">
                <th className="p-2.5 border-r border-amber-700/20">Medicamento</th>
                <th className="p-2.5 border-r border-amber-700/20">Preparación</th>
                <th className="p-2.5 border-r border-amber-700/20">Diluyente</th>
                <th className="p-2.5">Velocidad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              <tr className="bg-[#fffbee]">
                <td className="p-2.5 font-black text-slate-950 border-r border-slate-300">
                  Adrenalina
                </td>
                <td className="p-2.5 font-bold font-mono border-r border-slate-300">
                  0.3 × <span className="underline px-1 text-[#0b2e59]">{pesoValido ? pesoNum : "___"}</span> kg ={" "}
                  <span className="underline px-1 text-[#c0392b] font-black">
                    {mgMetodoB || "___"}
                  </span>{" "}
                  mg/500cc
                </td>
                <td className="p-2.5 font-semibold border-r border-slate-300">SSN 0.9% o DAD 5%</td>
                <td className="p-2.5 font-bold font-mono">10 cc/hr = 0.1 mcg/kg/min</td>
              </tr>
              <tr className="bg-white">
                <td className="p-2.5 font-black text-slate-950 border-r border-slate-300">
                  Noradrenalina
                </td>
                <td className="p-2.5 font-bold font-mono border-r border-slate-300">
                  0.3 × <span className="underline px-1 text-[#0b2e59]">{pesoValido ? pesoNum : "___"}</span> kg ={" "}
                  <span className="underline px-1 text-[#c0392b] font-black">
                    {mgMetodoB || "___"}
                  </span>{" "}
                  mg/500cc
                </td>
                <td className="p-2.5 font-semibold border-r border-slate-300">SSN 0.9% o DAD 5%</td>
                <td className="p-2.5 font-bold font-mono">10 cc/hr = 0.1 mcg/kg/min</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* RECUADRO FINAL HIDROCORTISONA */}
        <div className="border-2 border-[#0b2e59] bg-[#eef5ff] rounded-xl p-3.5 text-xs text-slate-900 leading-relaxed">
          <span className="font-black text-[#0b2e59]">
            ■ HIDROCORTISONA (100 mg/m²/día):
          </span>{" "}
          Considerar en choque refractario a vasoactivos, sospecha de insuficiencia suprarrenal (hipoglicemia + uso reciente de esteroides) o dosis vasoactivo &gt;0.25 mcg/kg/min.
        </div>

        {/* ORDEN MÉDICA SIMPLIFICADA (SOLO SEGÚN MEDICAMENTO, MÉTODO Y PESO) */}
        <div className="border-2 border-[#0b2e59] rounded-2xl p-4 sm:p-5 bg-[#f7fafd] space-y-4 shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h3 className="text-xs sm:text-sm font-black uppercase text-[#0b2e59]">
              Orden Médica
            </h3>

            {filasOrden.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={copiarOrden}
                  className="bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-black px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {copiado ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiado ? "Copiada" : "Copiar Orden"}</span>
                </button>
                <button
                  type="button"
                  onClick={descargarOrdenTxt}
                  className="bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar (.txt)</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-black text-slate-700 mb-1">
                Medicamento:
              </label>
              <select
                disabled={soloLectura}
                value={data.medicamento || ""}
                onChange={(e) =>
                  update({
                    medicamento: e.target.value as VasopresoresData["medicamento"],
                  })
                }
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#0b2e59]"
              >
                <option value="">Seleccione medicamento...</option>
                <option value="adrenalina">Adrenalina</option>
                <option value="noradrenalina">Noradrenalina</option>
                <option value="ambos">Adrenalina y Noradrenalina</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-black text-slate-700 mb-1">
                Método:
              </label>
              <select
                disabled={soloLectura}
                value={metodoActivo}
                onChange={(e) =>
                  update({ metodo: e.target.value as VasopresoresData["metodo"] })
                }
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-bold text-slate-900 outline-none focus:ring-2 focus:ring-[#0b2e59]"
              >
                <option value="metodo_a">Método A (1 mg en 50 cc)</option>
                <option value="metodo_b">
                  Método B (0.3 × peso(kg) mg / 500 cc)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-black text-slate-700 mb-1">
                Peso (kg):
              </label>
              <input
                type="text"
                disabled={soloLectura}
                value={pesoActivoStr}
                onChange={(e) => update({ pesoKg: e.target.value })}
                placeholder="ej. 18"
                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 font-bold text-center outline-none focus:ring-2 focus:ring-[#0b2e59]"
              />
            </div>
          </div>

          {filasOrden.length === 0 ? (
            <div className="bg-white border border-slate-300 rounded-xl p-4 text-center text-slate-500 font-semibold">
              Seleccione un medicamento y verifique el peso para generar la orden médica.
            </div>
          ) : (
            <div className="border-2 border-[#0b2e59] rounded-xl overflow-hidden shadow-sm overflow-x-auto bg-white">
              <table className="w-full border-collapse text-left text-xs min-w-[560px]">
                <thead>
                  <tr
                    className={`font-black ${
                      metodoActivo === "metodo_b"
                        ? "bg-[#f4b400] text-slate-950"
                        : "bg-[#0e7490] text-white"
                    }`}
                  >
                    <th className="p-2.5 border-r border-black/15">
                      Medicamento
                    </th>
                    <th className="p-2.5 border-r border-black/15">
                      Preparación
                    </th>
                    <th className="p-2.5 border-r border-black/15">Diluyente</th>
                    <th className="p-2.5">Velocidad</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {filasOrden.map((fila) => (
                    <tr
                      key={fila.medicamento}
                      className={
                        metodoActivo === "metodo_b"
                          ? "bg-[#fffbee]"
                          : "bg-[#eef8fa]"
                      }
                    >
                      <td className="p-2.5 font-black text-slate-950 border-r border-slate-300">
                        {fila.medicamento}
                      </td>
                      <td className="p-2.5 font-bold font-mono border-r border-slate-300">
                        {fila.preparacion}
                      </td>
                      <td className="p-2.5 font-semibold border-r border-slate-300">
                        {fila.diluyente}
                      </td>
                      <td className="p-2.5 font-bold font-mono">
                        {fila.velocidad}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
