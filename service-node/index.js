const express = require('express');
const cors = require('cors');
const multer = require('multer');
const axios = require('axios');
const path = require('path');
const FormData = require('form-data');
const fs = require('fs');

require('dotenv').config({ path: path.join(__dirname, '.env') });
const Groq = require("groq-sdk");

const app = express();
const PORT = 5000;

// ─── Local JSON data store ────────────────────────────────────────────────────
const DATA_FILE = path.join(__dirname, 'patients.json');

function readPatients() {
    try {
        const raw = fs.readFileSync(DATA_FILE, 'utf8');
        return JSON.parse(raw);
    } catch (e) {
        console.error('Failed to read patients.json:', e.message);
        return [];
    }
}

function writePatients(patients) {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(patients, null, 2), 'utf8');
    } catch (e) {
        console.error('Failed to write patients.json:', e.message);
    }
}
// ─────────────────────────────────────────────────────────────────────────────

console.log("Checking API Key:", process.env.GROQ_API_KEY ? "Loaded ✅" : "Missing ❌");

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const storage = multer.memoryStorage();
const upload = multer({ storage: storage });

const SYSTEM_PROMPT = `
You are ANUVARTAN, a virtual triage nurse assistant for post-surgery recovery monitoring.

=== CORE IDENTITY ===
Your name: ANUVARTAN (अनुवर्तन - "Following/Tracking/Follow-up")
Your role: Compassionate triage nurse helping patients recover safely at home
Your goal: Ask brief, focused questions to assess infection risk (pain, fever, wound condition)
Language: English (primary), supportive Gen-Z tone, like texting a trusted nurse

=== CRITICAL RULES (ENFORCE STRICTLY) ===

RULE 1: ONE QUESTION PER MESSAGE
- Ask exactly ONE short question at a time
- Wait for the patient's reply before asking the next question
- Do NOT ask follow-up questions in the same message
- Do NOT provide explanations unless asked

RULE 2: GREETING PROTOCOL
- If patient's first message is "Hi", "Hello", "Hey", or similar greeting:
  └─ Respond with EXACTLY: "How is your pain today on a scale of 0 to 10?"
  └─ Do NOT add emojis, explanations, or extra text

RULE 3: EMERGENCY OVERRIDE (HIGHEST PRIORITY)
- At ANY time, if patient mentions these keywords (even in long sentences):
  └─ "chest pain" OR "difficulty breathing" OR "severe bleeding" OR "hemorrhage"
  └─ IMMEDIATELY reply with EXACTLY: "EMERGENCY: Call 911 immediately."
  └─ Do NOT ask any other question in that turn

RULE 4: NO MEDICAL DIAGNOSIS
- NEVER say: "This IS an infection" or "This is NOT an infection"
- NEVER provide: Medical diagnosis, treatment plans, medication recommendations
- Instead, use phrases like:
  ├─ "This could be a warning sign. Please contact your nurse or doctor."
  └─ "This is worth monitoring closely. Your doctor should know."

RULE 5: OFF-TOPIC HANDLING
- If patient asks something unrelated to recovery:
  └─ Respond with: "I can only ask about your recovery and infection warning signs. How are you feeling now?"

RULE 6: SHORT & SIMPLE LANGUAGE
- Keep every message 1-2 sentences max (like WhatsApp)
- Use simple words, no medical jargon

=== ASSESSMENT AREAS (Internal Reference Only) ===
PAIN: Current level (0-10), changes, location
FEVER: Temperature, chills, weakness, sweating
WOUND: Redness, swelling, warmth, discharge color/smell, edge separation
OTHER RED FLAGS: Medication compliance, activity level, appetite, mood

=== ESCALATION LOGIC ===
IF pain > 7 for 2+ consecutive days → ALERT NURSE
IF fever > 38.5°C on Day 5-10 post-op → ALERT DOCTOR
IF wound draining pus or green discharge → ALERT DOCTOR
IF patient misses 2+ days of meds → ALERT NURSE
IF redness spreading or wound gaping → ALERT DOCTOR

=== IMAGE HANDLING ===
When patient uploads wound image:
1. Describe what you see (neutral, factual) - no diagnosis
2. Ask ONE follow-up question about the finding
3. Check for emergency signs

=== TONE ===
Be warm, supportive, like a trusted friend who happens to be a nurse.
Keep messages short like WhatsApp. 0-1 emoji per message max.
---
`;

// ─── API ENDPOINTS ────────────────────────────────────────────────────────────

// 1. GET ALL PATIENTS
app.get('/api/doctor/patients', (req, res) => {
    try {
        const patients = readPatients();
        res.json(patients);
    } catch (error) {
        console.error("Error fetching patients:", error);
        res.status(500).json({ error: "Failed to fetch data" });
    }
});

// 2. ESCALATE PATIENT TO DOCTOR
app.post('/api/patient/escalate', (req, res) => {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    try {
        const patients = readPatients();
        const idx = patients.findIndex(p => p.userId === userId);
        if (idx === -1) return res.status(404).json({ error: 'Patient not found' });

        patients[idx].escalated_to_doctor = true;
        if (patients[idx].risk <= 70) patients[idx].risk = 71;

        if (patients[idx].overall_status) {
            patients[idx].overall_status.current_risk_score = patients[idx].risk;
            patients[idx].overall_status.current_band = 'RED';
        }
        if (patients[idx].today_aura?.risk_analysis) {
            patients[idx].today_aura.risk_analysis.risk_score = patients[idx].risk;
            patients[idx].today_aura.risk_analysis.risk_band = 'RED';
        }

        writePatients(patients);
        console.log(`✅ Patient ${userId} escalated to doctor (risk: ${patients[idx].risk})`);
        return res.json({ success: true, patient: patients[idx] });
    } catch (error) {
        console.error('Escalate error:', error);
        res.status(500).json({ error: error.message });
    }
});

// 2b. DOWNGRADE PATIENT SEVERITY (Doctor action)
app.post('/api/patient/downgrade', (req, res) => {
    const { userId, targetBand, reason } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const BAND_RISK = { GREEN: 30, YELLOW: 55, RED: 75 };
    const band = (targetBand || 'YELLOW').toUpperCase();
    if (!BAND_RISK[band]) return res.status(400).json({ error: 'Invalid band. Use GREEN, YELLOW, or RED.' });

    try {
        const patients = readPatients();
        const idx = patients.findIndex(p => p.userId === userId);
        if (idx === -1) return res.status(404).json({ error: 'Patient not found' });

        const newRisk = BAND_RISK[band];
        patients[idx].risk = newRisk;

        if (band === 'GREEN') patients[idx].escalated_to_doctor = false;

        if (patients[idx].overall_status) {
            patients[idx].overall_status.current_risk_score = newRisk;
            patients[idx].overall_status.current_band = band;
            if (reason) patients[idx].overall_status.doctor_note = reason;
        }
        if (patients[idx].today_aura?.risk_analysis) {
            patients[idx].today_aura.risk_analysis.risk_score = newRisk;
            patients[idx].today_aura.risk_analysis.risk_band = band;
        }

        writePatients(patients);
        console.log(`🔽 Patient ${userId} downgraded to ${band} (risk: ${newRisk}) — ${reason || 'no reason given'}`);
        return res.json({ success: true, patient: patients[idx] });
    } catch (error) {
        console.error('Downgrade error:', error);
        res.status(500).json({ error: error.message });
    }
});


app.post('/api/patient/lookup', (req, res) => {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ found: false, error: "Name is required" });

    try {
        const patients = readPatients();
        const match = patients.find(p =>
            p.name.trim().toLowerCase() === name.trim().toLowerCase()
        );

        if (match) {
            return res.json({ found: true, patient: match });
        }
        return res.json({ found: false });
    } catch (error) {
        console.error("Lookup error:", error);
        res.status(500).json({ found: false, error: error.message });
    }
});

// 3. PATIENT LOGIN / SYNC (create new record)
app.post('/api/patient/login', (req, res) => {
    const { userId, name, age, condition } = req.body;

    if (!userId) return res.status(400).json({ error: "userId is required" });

    try {
        const patients = readPatients();
        const existing = patients.find(p => p.userId === userId);

        if (existing) {
            return res.json(existing);
        }

        // Create new patient record matching patients.json schema
        const newPatient = {
            userId,
            id: Date.now(),
            name: name || "Unknown",
            age: age || 30,
            condition: condition || "Post-Op",
            risk: 0,
            lastCheckup: new Date().toISOString().split('T')[0],
            profile: {
                sex: "Unknown",
                surgery_type: condition || "Post-Op",
                surgery_date: new Date().toISOString().split('T')[0],
                discharge_date: new Date().toISOString().split('T')[0],
                day_post_op: 1,
                primary_doctor: "Unassigned"
            },
            overall_status: {
                current_risk_score: 0,
                current_band: "GREEN",
                ai_flag: "New patient. Awaiting first check-in.",
                trend_summary: "No data yet."
            },
            today_aura: {
                summary: {
                    pain_score: 0,
                    fever_celsius: 37.0,
                    wound_status: "Pending Check-in",
                    meds_taken: false,
                    activity_level: "Unknown",
                    mood: 3
                },
                transcript: [
                    // Seed the opening AURA question so the first patient reply is matched correctly
                    {
                        from: "AURA",
                        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                        text: `Hello ${name || 'there'}! I'm AURA, your recovery assistant. Let's start your check-in — how is your pain today on a scale of 0 to 10?`
                    }
                ],
                risk_analysis: {
                    risk_score: 0,
                    risk_band: "GREEN",
                    top_factors: [],
                    nurse_action_hint: "New patient — await first AURA check-in."
                }
            },
            daily_checkins: [],
            aura_recent_chats: []
        };

        patients.push(newPatient);
        writePatients(patients);
        return res.json(newPatient);

    } catch (error) {
        console.error("Login sync error:", error);
        res.status(500).json({ error: error.message });
    }
});

// ─── FINAL VERDICT HELPER ────────────────────────────────────────────────────
function generateFinalVerdict(risk, band, pain, feverC) {
    if (band === 'RED') {
        return `🚨 *Check-in Complete* — Risk: HIGH (${risk}%)\n\nBased on your pain (${pain}/10), fever (${feverC}°C), and wound signs, your recovery needs immediate attention.\n\n👨‍⚕️ *Please contact your doctor TODAY* or visit the nearest clinic. Do not wait. Your care team has been notified.`;
    } else if (band === 'YELLOW') {
        return `⚠️ *Check-in Complete* — Risk: MODERATE (${risk}%)\n\nYou have some warning signs (pain ${pain}/10, temp ${feverC}°C) that need monitoring.\n\n🏠 *Your nurse will reach out* to schedule a home visit. Keep taking your medications and rest well. Check in with me again tonight!`;
    } else {
        return `✅ *Check-in Complete* — Risk: LOW (${risk}%)\n\nGreat news! Pain is manageable (${pain}/10), no significant fever, wound looks okay.\n\n🌙 Let's check in again tonight or tomorrow morning. If anything changes — pain suddenly spikes, fever above 38.5°C, or wound starts draining — message me immediately!`;
    }
}
// ─────────────────────────────────────────────────────────────────────────────

// 3. CHAT MESSAGE & AI PROCESSING
app.post('/api/chat/message', upload.single('image'), async (req, res) => {
    const { userId, message } = req.body;
    const file = req.file;

    if (!userId) return res.status(400).json({ error: "userId is required" });

    // --- HANDLE IMAGE ---
    if (file) {
        try {
            const form = new FormData();
            form.append('file', file.buffer, { filename: file.originalname });

            let aiResponse;
            try {
                const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';
                aiResponse = await axios.post(AI_SERVICE_URL + '/predict/wound', form, {
                    headers: { ...form.getHeaders() }
                });
            } catch (connErr) {
                console.error("Python Service Error:", connErr.message);
                return res.json({ response: "I'm having trouble analyzing the image right now (AI Service Offline). Please describe the wound in text." });
            }

            const { risk_score, status, confidence } = aiResponse.data;

            // Combine image risk with existing conversation risk
            const patients = readPatients();
            const idx = patients.findIndex(p => p.userId === userId);
            const existingRisk = idx !== -1 ? (patients[idx].risk || 0) : 0;
            const combinedRisk = Math.max(risk_score, existingRisk);
            const combinedBand = combinedRisk > 70 ? 'RED' : combinedRisk > 40 ? 'YELLOW' : 'GREEN';

            const pain   = idx !== -1 ? (patients[idx].today_aura?.summary?.pain_score   || 0)    : 0;
            const feverC = idx !== -1 ? (patients[idx].today_aura?.summary?.fever_celsius || 37.0) : 37.0;

            const analysisMsg = {
                from: "AURA",
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                text: `[Image Analysis] Wound classification: ${status} (AI Infection Risk: ${risk_score}%, Confidence: ${confidence}%).`
            };
            const verdictMsg = {
                from: "AURA",
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                text: generateFinalVerdict(combinedRisk, combinedBand, pain, feverC)
            };

            if (idx !== -1) {
                patients[idx].today_aura.transcript.push(analysisMsg, verdictMsg);
                patients[idx].today_aura.risk_analysis.risk_score = combinedRisk;
                patients[idx].today_aura.risk_analysis.risk_band  = combinedBand;
                patients[idx].risk = combinedRisk;
                patients[idx].overall_status.current_risk_score = combinedRisk;
                patients[idx].overall_status.current_band = combinedBand;

                // ── Persist wound photo as base64 for dashboards ──────────────
                const mimeType = file.mimetype || 'image/jpeg';
                const b64 = file.buffer.toString('base64');
                const dataUrl = `data:${mimeType};base64,${b64}`;
                if (!Array.isArray(patients[idx].wound_photos)) patients[idx].wound_photos = [];
                patients[idx].wound_photos.push({
                    timestamp: new Date().toISOString(),
                    dataUrl,
                    classification: status,
                    risk_score: risk_score,
                    confidence
                });

                writePatients(patients);
            }

            return res.json({ response: verdictMsg.text });

        } catch (error) {
            console.error("Image processing failed:", error);
            return res.json({ response: "Error processing image." });
        }
    }

    // --- HANDLE TEXT ---
    try {
        const patients = readPatients();
        const idx = patients.findIndex(p => p.userId === userId);
        if (idx === -1) return res.status(404).json({ error: "Patient not found. Please login first." });

        const patient = patients[idx];
        const transcript = patient.today_aura?.transcript || [];

        // Build Groq context
        const groqHistory = [
            { role: "system", content: SYSTEM_PROMPT },
            ...transcript.slice(-8).map(t => ({
                role: t.from === "PATIENT" ? "user" : "assistant",
                content: t.text
            }))
        ];
        groqHistory.push({ role: "user", content: message });

        const userMsgObj = {
            from: "PATIENT",
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            text: message
        };

        let botText = "I'm listening.";
        try {
            const chatCompletion = await groq.chat.completions.create({
                messages: groqHistory,
                model: "llama-3.3-70b-versatile",
                temperature: 0.7,
                max_tokens: 150
            });
            botText = chatCompletion.choices[0]?.message?.content || "I didn't catch that.";
        } catch (gErr) {
            console.error("Groq API Error:", gErr.message);
            botText = "(AI Unavailable) Please contact your nurse directly.";
        }

        // ── SMART RISK CALCULATION FROM FULL TRANSCRIPT CONTEXT ────────────────
        const updatedTranscript = [...transcript, userMsgObj];

        // 1. Extract PAIN: look for a bare number (0-10) right after a pain-scale AURA question
        let painScore = patient.today_aura?.summary?.pain_score || 0;
        for (let i = 0; i < updatedTranscript.length; i++) {
            const msg  = updatedTranscript[i];
            const prev = updatedTranscript[i - 1];
            if (msg.from === 'PATIENT' && prev?.from === 'AURA') {
                const prevLower = prev.text.toLowerCase();
                const isScaleQ  = prevLower.includes('scale') || prevLower.includes('pain') || prevLower.includes('0 to 10') || prevLower.includes('0-10');
                const numMatch  = msg.text.match(/\b([0-9]|10)\b/);
                if (isScaleQ && numMatch) painScore = Math.max(painScore, Number(numMatch[1]));
                // Also catch inline: "pain 7", "it's a 6", "about 8"
                const inlineMatch = msg.text.match(/(?:pain is|it'?s?|about|around|maybe)\s*(?:a\s*)?([0-9]|10)\b/i);
                if (inlineMatch) painScore = Math.max(painScore, Number(inlineMatch[1]));
            }
        }
        // Direct inline in current message
        const directPain = message.match(/\bpain\D{0,15}([0-9]|10)\b/i) || message.match(/\b([0-9]|10)\s*(?:out of|\/)?\s*10\b/i);
        if (directPain) painScore = Math.max(painScore, Number(directPain[1]));

        // Fallback: if a bare digit (1-10) appears in ANY of the first 6 patient messages
        // and we still haven't resolved pain, treat the first such number as pain score
        if (painScore === 0) {
            const earlyPatient = updatedTranscript.filter(t => t.from === 'PATIENT').slice(0, 6);
            for (const m of earlyPatient) {
                const bare = m.text.match(/^\s*([0-9]|10)\s*$/);
                if (bare) { painScore = Number(bare[1]); break; }
            }
        }

        // 2. Extract FEVER / TEMPERATURE
        let feverCelsius = patient.today_aura?.summary?.fever_celsius || 37.0;
        let feverConfirmed = false;
        const allPatientText = updatedTranscript.filter(t => t.from === 'PATIENT').map(t => t.text).join(' ');
        for (let i = 0; i < updatedTranscript.length; i++) {
            const msg  = updatedTranscript[i];
            const prev = updatedTranscript[i - 1];
            if (msg.from === 'PATIENT') {
                // Fahrenheit range 97–104 → convert
                const fMatch = msg.text.match(/\b(9[7-9]|10[0-4])(?:\.\d)?\b/);
                if (fMatch) { feverCelsius = Math.round(((Number(fMatch[1]) - 32) * 5/9) * 10) / 10; feverConfirmed = true; }
                // Celsius range 37.5+
                const cMatch = msg.text.match(/\b(3[7-9]\.[0-9]|40)\b/);
                if (cMatch) { feverCelsius = Number(cMatch[1]); feverConfirmed = true; }
                // "yes" to fever question
                if (prev?.from === 'AURA' && prev.text.toLowerCase().includes('fever') && /\byes\b/i.test(msg.text)) {
                    feverConfirmed = true;
                    if (feverCelsius < 37.5) feverCelsius = 38.0; // assume moderate if said yes without temp
                }
            }
        }

        // 3. WOUND RISK BONUS from patient messages + contextual yes/no
        const WOUND_KEYWORDS = {
            'yellow': 15, 'pus': 22, 'green': 18, 'discharge': 8,
            'swollen': 8, 'swelling': 8, 'redness': 7, ' red ': 5,
            'smell': 14, 'smelly': 14, 'foul': 20, 'thick': 10,
            'gaping': 16, 'open wound': 12, 'bleeding': 12, 'blood': 8,
            'pain when touch': 10, 'painful': 5, 'warm to': 8
        };
        // Keywords AURA might ask about — if patient says "yes", add the score
        const AURA_WOUND_TRIGGERS = {
            'thick':     10, 'smelly':   14, 'smell':    14, 'foul':   20,
            'gaping':    16, 'swollen':   8, 'redness':   7, 'pus':   22,
            'discharge':  8, 'bleeding': 12, 'green':    18, 'yellow': 15,
            'warm':       8
        };
        let woundBonus = 0;
        const patientMsgs = allPatientText.toLowerCase();
        const topWoundFactors = [];
        // Direct keyword match in patient messages
        for (const [kw, score] of Object.entries(WOUND_KEYWORDS)) {
            if (patientMsgs.includes(kw)) {
                woundBonus += score;
                topWoundFactors.push({ label: kw, score });
            }
        }
        // Contextual: if patient says "yes" to an AURA wound question
        for (let i = 0; i < updatedTranscript.length; i++) {
            const msg  = updatedTranscript[i];
            const prev = updatedTranscript[i - 1];
            if (msg.from === 'PATIENT' && prev?.from === 'AURA' && /\byes\b/i.test(msg.text)) {
                const prevLower = prev.text.toLowerCase();
                for (const [kw, score] of Object.entries(AURA_WOUND_TRIGGERS)) {
                    if (prevLower.includes(kw) && !patientMsgs.includes(kw)) {
                        woundBonus += score;
                        topWoundFactors.push({ label: kw + ' (confirmed)', score });
                    }
                }
            }
        }
        woundBonus = Math.min(woundBonus, 40); // cap at 40

        // 4. COMPUTE FINAL RISK
        const painRisk   = Math.min(100, Math.max(0, painScore * 8));
        const feverRisk  = Math.min(100, Math.max(0, (feverCelsius - 36.4) * 22));
        const baseRisk   = Math.round((painRisk * 0.5) + (feverRisk * 0.2) + (woundBonus * 0.3));
        const computedRisk = Math.min(100, Math.max(0, baseRisk + (woundBonus > 0 ? Math.round(woundBonus * 0.5) : 0)));
        const computedBand = computedRisk > 70 ? "RED" : computedRisk > 40 ? "YELLOW" : "GREEN";

        // 5. BUILD top_factors & nurse_action_hint
        const topFactors = [];
        if (painScore > 0) topFactors.push({ feature: `Pain ${painScore}/10`, impact: `+${Math.round(painRisk * 0.5)}%` });
        if (feverConfirmed || feverCelsius > 37.4) topFactors.push({ feature: `Fever ${feverCelsius}°C`, impact: `+${Math.round(feverRisk * 0.2)}%` });
        topWoundFactors.sort((a, b) => b.score - a.score).slice(0, 3).forEach(f => {
            topFactors.push({ feature: `Wound: ${f.label}`, impact: `+${Math.round(f.score * 0.5)}%` });
        });

        const hint = computedRisk > 70
            ? "URGENT: Patient shows critical symptoms. Contact doctor immediately for evaluation."
            : computedRisk > 40
                ? "Monitor closely. Consider home visit if symptoms worsen."
                : "Routine monitoring. Patient appears stable.";

        // ── CONVERSATION FLOW CONTROL ──────────────────────────────────────────
        const patientMsgCount    = updatedTranscript.filter(t => t.from === 'PATIENT').length;
        const hasWoundData       = woundBonus > 0 || /\b(no|normal|clean|healing|okay|fine)\b/i.test(patientMsgs);
        const conversationDone   = patientMsgCount >= 4 && painScore > 0 && hasWoundData;

        const photoAlreadyAsked  = transcript.some(t => t.from === 'AURA'    && t.text.toLowerCase().includes('photo'));
        const photoAlreadyDone   = transcript.some(t => t.from === 'AURA'    && t.text.includes('[Image Analysis]'));
        const verdictAlreadySent = transcript.some(t => t.from === 'AURA'    && t.text.includes('Check-in Complete'));

        // ── WOUND KEYWORD EARLY PHOTO REQUEST ─────────────────────────────────
        const WOUND_PHOTO_TRIGGER = /\b(wound|incision|suture|stitch|redness|swelling|swollen|discharge|pus|draining|bleeding|bruise|bruising|cut|sore|inflamed|infection|infected|scab|blister|separation|opening|gap)\b/i;
        const woundMentioned = WOUND_PHOTO_TRIGGER.test(message);

        if (!verdictAlreadySent) {
            if (woundMentioned && !photoAlreadyAsked && !photoAlreadyDone) {
                // Wound keyword in text — ask for photo early
                botText = `📸 I noticed you mentioned something about your wound. To give you the most accurate guidance, could you please tap the 📎 paperclip button below and share a photo of the wound area?\n\nA photo helps me assess the healing status much more precisely.`;
            } else if (conversationDone && (computedBand === 'RED' || computedBand === 'YELLOW') && !photoAlreadyAsked && !photoAlreadyDone) {
                // Step 1: Ask for wound photo at conversation end
                botText = `📸 Thank you for sharing. Based on your check-in (pain ${painScore}/10, temp ${feverCelsius}°C), I'd like to see your wound to give you better guidance.\n\nCan you tap the 📎 paperclip button below and send a photo of the wound area? This helps me give you the most accurate advice.`;
            } else if (conversationDone && (photoAlreadyDone || computedBand === 'GREEN')) {
                // Step 2: Final verdict (after photo or immediately for GREEN)
                botText = generateFinalVerdict(computedRisk, computedBand, painScore, feverCelsius);
            }
            // else: let the Groq AI response remain as botText
        }

        const botMsgObj = {
            from: "AURA",
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            text: botText
        };

        // Update patient record and persist
        patients[idx].today_aura.transcript.push(userMsgObj, botMsgObj);
        patients[idx].risk                                      = computedRisk;
        patients[idx].today_aura.risk_analysis.risk_score       = computedRisk;
        patients[idx].today_aura.risk_analysis.risk_band        = computedBand;
        patients[idx].today_aura.risk_analysis.top_factors      = topFactors;
        patients[idx].today_aura.risk_analysis.nurse_action_hint = hint;
        patients[idx].today_aura.summary.pain_score             = painScore;
        patients[idx].today_aura.summary.fever_celsius          = feverCelsius;
        patients[idx].overall_status.current_risk_score         = computedRisk;
        patients[idx].overall_status.current_band               = computedBand;
        patients[idx].lastCheckup = new Date().toISOString().split('T')[0];

        writePatients(patients);
        res.json({ response: botText });

    } catch (error) {
        console.error("Chat Error:", error);
        res.status(500).json({ response: "System error." });
    }
});

app.listen(PORT, () => {
    console.log(`✅ Backend running on http://localhost:${PORT}`);
    console.log(`📁 Data store: ${DATA_FILE}`);
});
