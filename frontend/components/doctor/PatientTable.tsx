"use client"

import { Button } from "@/components/ui/button"
import { clsx } from "clsx"
import { Activity, AlertTriangle, Calendar, CheckCircle, ChevronDown, ChevronRight, Image as ImageIcon, MessageSquare, Phone, TrendingDown, TrendingUp } from "lucide-react"
import { useEffect, useState } from "react"

type Patient = {
    id: number
    userId: string
    name: string
    age: number
    condition: string
    risk: number
    lastCheckup: string
    escalated_to_doctor?: boolean
    // Detailed Profile (Optional)
    profile?: {
        sex: string,
        phone: string,
        surgery_type: string,
        surgery_date: string,
        discharge_date: string,
        day_post_op: number,
        primary_doctor: string,
        assigned_nurse: string,
        diagnosis: string,
        comorbidities: string[]
    },
    overall_status?: {
        current_risk_score: number,
        current_band: string,
        ai_flag: string,
        trend_summary: string
    },
    daily_checkins?: Array<{
        day_post_op: number,
        date: string,
        pain: number,
        fever_celsius: number,
        wound_status: string,
        meds_taken: boolean,
        activity: string,
        mood: number,
        risk_score: number,
        risk_band: string
    }>,
    wound_photos?: Array<{
        timestamp: string,
        dataUrl: string,
        classification: string,
        risk_score: number,
        confidence: number
    }>,
    ai_insights?: {
        risk_curve: any[],
        model_breakdown: Array<{ feature: string, contribution: string }>,
        doctor_summary: string
    },
    nurse_visits?: Array<{
        date: string,
        time: string,
        nurse: string,
        vitals: any,
        decision: string,
        notes: string,
        wound_assessment: any
    }>,
    aura_recent_chats?: Array<{
        date: string,
        messages: Array<{ from: string, time: string, text: string }>
    }>
}

export function PatientTable() {
  const [patients, setPatients] = useState<Patient[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)
  // Doctor action state
  const [showDowngradePanel, setShowDowngradePanel] = useState(false)
  const [downgradeBand, setDowngradeBand] = useState<"YELLOW" | "GREEN">("YELLOW")
  const [downgradeReason, setDowngradeReason] = useState("")
  const [downgradeLoading, setDowngradeLoading] = useState(false)
  const [downgradeSuccess, setDowngradeSuccess] = useState(false)
  const [showContactPanel, setShowContactPanel] = useState(false)

  useEffect(() => {
    const fetchPatients = async () => {
      try {
        const res = await fetch("/api/doctor/patients")
        const data = await res.json()
        if (Array.isArray(data)) {
            const redPatients = data
              .filter((p: Patient) => p.risk > 70)
              .sort((a: Patient, b: Patient) => b.risk - a.risk)
            setPatients(redPatients)
        } else {
            console.error("Expected array from API, got:", data)
            setPatients([])
        }
      } catch (error) {
        console.error("Failed to fetch patients:", error)
      } finally {
        setIsLoading(false)
      }
    }
    fetchPatients()
  }, [])

  // Reset action panels when a different patient is opened
  const openPatient = (p: Patient) => {
    setSelectedPatient(p)
    setShowDowngradePanel(false)
    setShowContactPanel(false)
    setDowngradeSuccess(false)
    setDowngradeReason("")
    setDowngradeBand("YELLOW")
  }

  const handleDowngrade = async () => {
    if (!selectedPatient?.userId) return
    setDowngradeLoading(true)
    try {
      const res = await fetch("/api/patient/downgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedPatient.userId, targetBand: downgradeBand, reason: downgradeReason }),
      })
      if (!res.ok) throw new Error("Downgrade failed")
      const { patient: updated } = await res.json()
      // Update local list — patient may drop off if no longer risk > 70
      setPatients(prev =>
        updated.risk > 70
          ? prev.map(p => p.userId === updated.userId ? updated : p)
          : prev.filter(p => p.userId !== updated.userId)
      )
      setSelectedPatient(updated)
      setDowngradeSuccess(true)
      setShowDowngradePanel(false)
    } catch (err) {
      console.error(err)
    } finally {
      setDowngradeLoading(false)
    }
  }

  return (
    <div className="w-full">
      {/* Section header */}
      <div className="flex items-center gap-3 mb-3">
        <h2 className="text-base font-bold text-slate-800">High Risk Patients</h2>
        {patients.length > 0 && (
          <span className="inline-flex items-center gap-1.5 bg-red-600 text-white text-xs font-bold px-2.5 py-0.5 rounded-full">
            <AlertTriangle className="w-3 h-3" />
            {patients.length} RED
          </span>
        )}
      </div>
      <div className="bg-white rounded-lg shadow-sm border border-red-100 overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-red-50 border-b border-red-100">
            <tr>
              <th className="p-4 font-semibold text-slate-700">Patient Name</th>
              <th className="p-4 font-semibold text-slate-700">Age</th>
              <th className="p-4 font-semibold text-slate-700">Condition</th>
              <th className="p-4 font-semibold text-slate-700">Risk Score</th>
              <th className="p-4 font-semibold text-slate-700">Last Check-in</th>
              <th className="p-4 font-semibold text-slate-700 text-right">Full Report</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {patients.length > 0 ? (
              patients.map((patient) => (
                <tr 
                  key={patient.userId || patient.id} 
                  className="hover:bg-slate-50 transition-colors cursor-pointer"
                  onClick={() => openPatient(patient)}
                >
                <td className="p-4 font-medium text-slate-900">
                    <div className="flex items-center gap-2 flex-wrap">
                      {patient.name}
                      {patient.escalated_to_doctor && (
                        <span className="inline-flex items-center gap-1 bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full animate-pulse">
                          🔴 Nurse Escalated
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-4 text-slate-600">{patient.age}</td>
                  <td className="p-4 text-slate-600">{patient.condition}</td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700 border border-red-200">
                        <AlertTriangle className="w-3 h-3" />
                        HIGH RISK
                      </span>
                      <span className="text-sm font-bold text-red-700">{patient.risk}%</span>
                    </div>
                  </td>
                  <td className="p-4 text-slate-600">{patient.lastCheckup}</td>
                  <td className="p-4 text-right">
                    <Button variant="ghost" size="sm" className="text-slate-400">
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </td>
                </tr>
              ))
            ) : (
              !isLoading && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-500">
                    <div className="flex flex-col items-center gap-2">
                       <CheckCircle className="w-8 h-8 text-green-500" />
                       <p className="font-medium">No high-risk (Red) patients right now.</p>
                       <p className="text-xs text-slate-400">Only patients with risk score &gt; 70 appear here.</p>
                    </div>
                  </td>
                </tr>
              )
            )}
            {isLoading && (
               <tr><td colSpan={6} className="p-8 text-center text-slate-500">Loading patient data...</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* FULL REPORT MODAL */}
      {selectedPatient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden">
            
            {/* Header */}
            <div className="p-5 border-b border-slate-200 bg-slate-50 flex justify-between items-start">
               <div className="flex gap-4">
                   <div className="h-12 w-12 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 font-bold text-lg">
                        {selectedPatient.name.charAt(0)}
                   </div>
                   <div>
                       <h2 className="text-xl font-bold text-slate-900">{selectedPatient.name}</h2>
                       <p className="text-sm text-slate-500 flex items-center gap-3">
                            <span>{selectedPatient.age} Yrs, {selectedPatient.profile?.sex || 'N/A'}</span>
                            <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                            <span>{selectedPatient.profile?.surgery_type || selectedPatient.condition}</span>
                       </p>
                       {selectedPatient.profile && (
                           <div className="flex flex-wrap gap-2 mt-2 text-xs">
                               <span className="bg-white border border-slate-200 px-2 py-0.5 rounded text-slate-600">
                                   POD {selectedPatient.profile.day_post_op}
                               </span>
                               <span className="bg-white border border-slate-200 px-2 py-0.5 rounded text-slate-600">
                                   Discharged: {selectedPatient.profile.discharge_date}
                               </span>
                               <span className="bg-white border border-slate-200 px-2 py-0.5 rounded text-slate-600">
                                   {selectedPatient.profile.primary_doctor}
                               </span>
                           </div>
                       )}
                   </div>
               </div>
               <div className="flex flex-col items-end gap-2">
                   <Button variant="ghost" onClick={() => setSelectedPatient(null)}>✕</Button>
                   <div className={clsx("px-3 py-1 rounded-full text-sm font-bold flex items-center gap-1.5",
                        selectedPatient.risk > 60 ? "bg-red-50 text-red-700 border border-red-100" : "bg-green-50 text-green-700 border border-green-100")}>
                        <TrendingUp className="w-4 h-4" />
                        Risk Score: {selectedPatient.risk}%
                   </div>
               </div>
            </div>
            
            <div className="flex-1 overflow-y-auto bg-slate-50/50 p-6">
                {selectedPatient.profile ? (
                    <div className="space-y-6">
                        {/* 1. Overall Status & AI Flag */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="md:col-span-2 bg-white p-4 rounded-xl border border-red-100 shadow-sm relative overflow-hidden">
                                <div className="absolute top-0 left-0 w-1 h-full bg-red-500"></div>
                                <h3 className="text-sm font-semibold text-slate-500 mb-1 flex items-center gap-2">
                                    <Activity className="w-4 h-4" /> AI Attention Flag
                                </h3>
                                <p className="text-lg font-medium text-slate-900 mb-2">
                                    "{selectedPatient.overall_status?.ai_flag}"
                                </p>
                                <p className="text-sm text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-100">
                                    <span className="font-semibold">Trend:</span> {selectedPatient.overall_status?.trend_summary}
                                </p>
                            </div>
                            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                                <h3 className="text-sm font-semibold text-slate-500 mb-3">AI Risk Factors</h3>
                                <ul className="space-y-2">
                                    {selectedPatient.ai_insights?.model_breakdown.map((item, idx) => (
                                        <li key={idx} className="flex justify-between text-xs items-center">
                                            <span className="text-slate-700 truncate max-w-[70%]">{item.feature}</span>
                                            <span className={item.contribution.startsWith('+') ? "text-red-600 font-bold" : "text-green-600 font-bold"}>
                                                {item.contribution}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>

                        {/* 2. 7-Day Check-in History */}
                        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
                                <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                                    <Calendar className="w-4 h-4 text-blue-600" /> 7-Day Recovery Tracker
                                </h3>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs text-left">
                                    <thead className="bg-slate-50 text-slate-500 font-medium">
                                        <tr>
                                            <th className="p-3">Date (POD)</th>
                                            <th className="p-3">Pain (0-10)</th>
                                            <th className="p-3">Temp (°C)</th>
                                            <th className="p-3">Wound Status</th>
                                            <th className="p-3">Activity</th>
                                            <th className="p-3">Risk Band</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {selectedPatient.daily_checkins?.map((day, idx) => (
                                            <tr key={idx} className="hover:bg-slate-50">
                                                <td className="p-3 font-medium">{day.date} (Day {day.day_post_op})</td>
                                                <td className="p-3"><span className={clsx("px-2 py-0.5 rounded", day.pain > 5 ? "bg-red-100 text-red-700" : "bg-slate-100")}>{day.pain}</span></td>
                                                <td className="p-3">{day.fever_celsius}°C</td>
                                                <td className="p-3 text-slate-600 max-w-[200px] truncate" title={day.wound_status}>{day.wound_status}</td>
                                                <td className="p-3 text-slate-600">{day.activity}</td>
                                                <td className="p-3">
                                                    <span className={clsx("px-2 py-0.5 rounded-full text-[10px] font-bold", 
                                                        day.risk_band === 'YELLOW' ? "bg-yellow-100 text-yellow-800" : 
                                                        day.risk_band === 'GREEN' ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800")}>
                                                        {day.risk_band}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* 3. Wound Photos & Recent Chat (Grid) */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            {/* Wound Gallery */}
                            <div className="bg-white rounded-xl border border-slate-200 shadow-sm">
                                <div className="px-4 py-3 border-b border-slate-100 flex justify-between items-center">
                                    <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                                        <ImageIcon className="w-4 h-4 text-purple-600" /> Wound Analysis
                                    </h3>
                                </div>
                                <div className="p-4">
                                    {selectedPatient.wound_photos && selectedPatient.wound_photos.length > 0 ? (
                                        <div className="grid grid-cols-2 gap-4">
                                            {selectedPatient.wound_photos.map((photo, idx) => (
                                                <div key={idx} className="space-y-2">
                                                    <div className="relative group rounded-lg overflow-hidden border border-slate-200 aspect-video bg-slate-100">
                                                        <img
                                                            src={photo.dataUrl}
                                                            alt={`Wound ${idx + 1}`}
                                                            className="w-full h-full object-cover"
                                                        />
                                                        <div className="absolute inset-0 bg-black/60 text-white flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-xs font-medium p-2 text-center gap-1">
                                                            <span>{photo.classification}</span>
                                                            <span className="text-slate-300">{new Date(photo.timestamp).toLocaleDateString()}</span>
                                                        </div>
                                                    </div>
                                                    <div className="text-xs space-y-1">
                                                        <div className="flex justify-between font-medium">
                                                            <span>Classification:</span>
                                                            <span className="text-slate-700">{photo.classification}</span>
                                                        </div>
                                                        <div className="flex justify-between font-medium">
                                                            <span>AI Risk:</span>
                                                            <span className={photo.risk_score > 70 ? "text-red-600" : photo.risk_score > 40 ? "text-amber-600" : "text-green-600"}>
                                                                {photo.risk_score}%
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between text-slate-500">
                                                            <span>Confidence:</span>
                                                            <span>{photo.confidence}%</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="flex flex-col items-center justify-center py-8 text-center text-slate-400">
                                            <ImageIcon className="w-10 h-10 mb-2 opacity-30" />
                                            <p className="text-sm font-medium">No wound photos yet</p>
                                            <p className="text-xs mt-1 max-w-[180px]">Photos appear here when the patient uploads via AURA chatbot</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                            
                            {/* Recent Chat Snippets */}
                            <div className="bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col h-full">
                                <div className="px-4 py-3 border-b border-slate-100">
                                    <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                                        <MessageSquare className="w-4 h-4 text-blue-600" /> Latest AURA Interactions
                                    </h3>
                                </div>
                                <div className="flex-1 overflow-y-auto p-4 space-y-4 max-h-[300px]">
                                    {selectedPatient.aura_recent_chats?.map((chat, idx) => (
                                        <div key={idx} className="space-y-2">
                                            <div className="sticky top-0 bg-white/95 backdrop-blur py-1 border-b border-slate-100 z-10">
                                                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{chat.date}</span>
                                            </div>
                                            {chat.messages.map((msg, mIdx) => (
                                                <div key={mIdx} className={clsx("flex flex-col text-xs p-2 rounded", msg.from === "AURA" ? "bg-slate-50" : "bg-blue-50 items-end")}>
                                                    <span className="font-bold mb-0.5 text-slate-400">{msg.from === "AURA" ? "AURA Bot" : "Patient"} • {msg.time}</span>
                                                    <p className="text-slate-800">{msg.text}</p>
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                         {/* 4. Doctor Actions */}
                         <div className="space-y-3">
                           {/* AI Recommendation */}
                           <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
                             <h3 className="font-bold text-blue-900 mb-1">AI Clinical Recommendation</h3>
                             <p className="text-blue-800 text-sm leading-relaxed">
                               {selectedPatient.ai_insights?.doctor_summary}
                             </p>
                           </div>

                           {/* Action row */}
                           <div className="flex flex-wrap gap-3">
                             {/* ── Reduce Severity ── */}
                             <Button
                               onClick={() => { setShowDowngradePanel(v => !v); setShowContactPanel(false) }}
                               variant="outline"
                               className="flex items-center gap-2 border-amber-300 text-amber-700 hover:bg-amber-50"
                             >
                               <TrendingDown className="w-4 h-4" />
                               Reduce Severity
                               <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showDowngradePanel ? "rotate-180" : ""}`} />
                             </Button>

                             {/* ── Contact Patient ── */}
                             <Button
                               onClick={() => { setShowContactPanel(v => !v); setShowDowngradePanel(false) }}
                               variant="outline"
                               className="flex items-center gap-2 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                             >
                               <Phone className="w-4 h-4" />
                               Contact Patient
                               <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showContactPanel ? "rotate-180" : ""}`} />
                             </Button>

                             <Button className="bg-blue-600 hover:bg-blue-700 text-white">
                               Approve Nurse Visit
                             </Button>
                             <Button variant="ghost" className="text-slate-600">
                               Mark as Reviewed
                             </Button>
                           </div>

                           {/* ── Downgrade Panel ── */}
                           {showDowngradePanel && (
                             <div className="border border-amber-200 bg-amber-50/60 rounded-xl p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                               <p className="text-sm font-semibold text-amber-800 flex items-center gap-2">
                                 <TrendingDown className="w-4 h-4" /> Downgrade severity for {selectedPatient.name}
                               </p>
                               <div className="flex gap-3">
                                 <button
                                   onClick={() => setDowngradeBand("YELLOW")}
                                   className={`flex-1 py-2 rounded-lg border text-sm font-semibold transition-colors ${
                                     downgradeBand === "YELLOW"
                                       ? "bg-amber-500 text-white border-amber-500"
                                       : "bg-white text-amber-700 border-amber-300 hover:bg-amber-100"
                                   }`}
                                 >
                                   🟡 Medium Risk (YELLOW)
                                 </button>
                                 <button
                                   onClick={() => setDowngradeBand("GREEN")}
                                   className={`flex-1 py-2 rounded-lg border text-sm font-semibold transition-colors ${
                                     downgradeBand === "GREEN"
                                       ? "bg-emerald-500 text-white border-emerald-500"
                                       : "bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-100"
                                   }`}
                                 >
                                   🟢 Low Risk (GREEN)
                                 </button>
                               </div>
                               <textarea
                                 rows={2}
                                 placeholder="Reason for downgrade (optional)…"
                                 value={downgradeReason}
                                 onChange={e => setDowngradeReason(e.target.value)}
                                 className="w-full text-sm border border-amber-200 rounded-lg px-3 py-2 bg-white resize-none focus:outline-none focus:ring-2 focus:ring-amber-300"
                               />
                               <div className="flex gap-2">
                                 <Button
                                   onClick={handleDowngrade}
                                   disabled={downgradeLoading}
                                   className="bg-amber-500 hover:bg-amber-600 text-white"
                                 >
                                   {downgradeLoading ? "Saving…" : "Confirm Downgrade"}
                                 </Button>
                                 <Button variant="ghost" onClick={() => setShowDowngradePanel(false)}>Cancel</Button>
                               </div>
                             </div>
                           )}

                           {/* ── Downgrade success banner ── */}
                           {downgradeSuccess && (
                             <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-emerald-800 text-sm font-medium animate-in fade-in duration-300">
                               <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                               Case severity updated. Patient moved to {selectedPatient.overall_status?.current_band || downgradeBand} band.
                             </div>
                           )}

                           {/* ── Contact Panel ── */}
                           {showContactPanel && (
                             <div className="border border-emerald-200 bg-emerald-50/60 rounded-xl p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
                               <p className="text-sm font-semibold text-emerald-800 flex items-center gap-2">
                                 <Phone className="w-4 h-4" /> Contact {selectedPatient.name}
                               </p>
                               <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                 {selectedPatient.profile?.phone ? (
                                   <a
                                     href={`tel:${selectedPatient.profile.phone}`}
                                     className="flex items-center gap-3 bg-white border border-emerald-200 rounded-lg px-4 py-3 hover:bg-emerald-50 transition-colors"
                                   >
                                     <div className="w-9 h-9 bg-emerald-100 rounded-full flex items-center justify-center">
                                       <Phone className="w-4 h-4 text-emerald-600" />
                                     </div>
                                     <div>
                                       <p className="text-xs text-slate-500">Patient Phone</p>
                                       <p className="text-sm font-bold text-slate-800">{selectedPatient.profile.phone}</p>
                                     </div>
                                   </a>
                                 ) : (
                                   <div className="flex items-center gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
                                     <div className="w-9 h-9 bg-slate-100 rounded-full flex items-center justify-center">
                                       <Phone className="w-4 h-4 text-slate-400" />
                                     </div>
                                     <div>
                                       <p className="text-xs text-slate-500">Patient Phone</p>
                                       <p className="text-sm text-slate-400 italic">Not on record</p>
                                     </div>
                                   </div>
                                 )}
                                 <div className="flex items-center gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
                                   <div className="w-9 h-9 bg-blue-100 rounded-full flex items-center justify-center">
                                     <MessageSquare className="w-4 h-4 text-blue-600" />
                                   </div>
                                   <div>
                                     <p className="text-xs text-slate-500">Assigned Nurse</p>
                                     <p className="text-sm font-bold text-slate-800">{selectedPatient.profile?.assigned_nurse || "—"}</p>
                                   </div>
                                 </div>
                               </div>
                             </div>
                           )}
                         </div>

                    </div>
                ) : (
                    // FALLBACK: Simple Mock Transcript (Legacy)
                    <div className="flex items-center justify-center h-full text-slate-500">
                        <div className="text-center">
                            <p>No detailed AI analysis available for this patient.</p>
                            <p className="text-sm">Standard legacy view.</p>
                            {/* ... legacy transcript placeholder if needed, or simple "Not Available" */}
                        </div>
                    </div>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
