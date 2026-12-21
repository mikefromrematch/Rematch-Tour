/* Read tour dates off a flyer image/PDF with Gemini (via Firebase AI Logic). */
(function () {
  // Tried in order; the first is better at messy lettering, the second is a fast fallback
  // used when the first is busy or slower than 40 seconds (a long advance email can take 20+).
  const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
  const MAX_SIDE = 2000;
  let aiMod = null;

  async function loadAI() {
    const f = await Live.init();
    await Live.appCheckReady(); // so the first AI request already carries an App Check token
    if (!aiMod) aiMod = await import(Live.sdk + 'firebase-ai.js');
    return { app: f.app, ai: aiMod };
  }

  // Shrink big photos before sending: faster, and phones take huge pictures.
  function imageToJpeg(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        const dataUrl = c.toDataURL('image/jpeg', 0.88);
        resolve({ mimeType: 'image/jpeg', data: dataUrl.split(',')[1], preview: dataUrl });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable-image')); };
      img.src = url;
    });
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = () => reject(new Error('unreadable-file'));
      r.readAsDataURL(file);
    });
  }

  async function prepare(file) {
    if (file.type === 'application/pdf') {
      if (file.size > 15 * 1024 * 1024) throw new Error('too-big');
      return { mimeType: 'application/pdf', data: await fileToBase64(file), preview: null };
    }
    if (!file.type.startsWith('image/')) throw new Error('not-image');
    return imageToJpeg(file);
  }

  function prompt() {
    const today = U.today();
    return [
      `Today is ${today}. This is a flyer or poster for a band's tour.`,
      'List every show/date printed on it, in order.',
      'Rules:',
      '- date: YYYY-MM-DD. If the year is printed, use it. If not, the show is upcoming: use the next occurrence of that month/day on or after today (never a past date).',
      '- yearPrinted: true only if a year is actually printed on the flyer for that date or for the whole tour.',
      '- printedWeekday: the weekday exactly as printed (e.g. "FRI"), or empty if none.',
      '- city: the city name only. state: the 2-letter US state or Canadian province code; infer it from the city if not printed. country: only if outside the US.',
      '- venue: only the venue name. Put anything else for that date (support acts, "w/ special guests", "sold out", "all ages", ticket info, times) in notes.',
      '- Skip dates that are clearly not shows (e.g. release dates) unless they are part of the tour list.',
      'tourName: the tour title if one is printed (e.g. "Winter Tour 2027"), otherwise empty.',
    ].join('\n');
  }

  function schema(S) {
    return S.object({
      properties: {
        tourName: S.string(),
        shows: S.array({
          items: S.object({
            properties: {
              date: S.string({ description: 'YYYY-MM-DD' }),
              printedWeekday: S.string(),
              yearPrinted: S.boolean(),
              city: S.string(),
              state: S.string(),
              country: S.string(),
              venue: S.string(),
              notes: S.string(),
            },
            optionalProperties: ['printedWeekday', 'yearPrinted', 'state', 'country', 'venue', 'notes'],
          }),
        }),
      },
      optionalProperties: ['tourName'],
    });
  }

  function friendly(e) {
    const m = String((e && (e.message || e.code)) || e);
    if (/not-configured/.test(m)) return "Flyer reading needs Firebase, which isn't set up on this copy of the app.";
    if (/too-big/.test(m)) return 'That PDF is over 15 MB. Try a screenshot or photo of the flyer instead.';
    if (/not-image|unreadable/.test(m)) return "Couldn't open that file. Use a photo, screenshot, or PDF of the flyer.";
    if (/429|quota|RESOURCE_EXHAUSTED/i.test(m)) return 'Too many flyer reads right now. Wait a minute and try again.';
    if (/app.?check/i.test(m)) return location.protocol === 'file:'
      ? "Reading files with AI needs a connection to tm.rematchtheband.com. Connect to the internet and restart the app."
      : 'Reading files with AI was blocked by Firebase App Check. Reload the page and try again.';
    if (/fetch|network|Failed to fetch|offline/i.test(m)) return "Couldn't reach the flyer reader. Check your connection and try again.";
    return "Couldn't read the flyer (" + m.slice(0, 140) + ').';
  }

  // Send a prompt + files to Gemini and get JSON back. Shared with the advance-email reader.
  async function ask(promptText, schemaFn, parts) {
    const { app, ai } = await loadAI();
    const aiInst = ai.getAI(app, { backend: new ai.GoogleAIBackend() });
    const content = [{ text: promptText }].concat(parts.map((p) => ({ inlineData: { mimeType: p.mimeType, data: p.data } })));
    let lastErr;
    for (const model of MODELS) {
      try {
        const m = ai.getGenerativeModel(aiInst, {
          model,
          generationConfig: { responseMimeType: 'application/json', responseSchema: schemaFn(ai.Schema), temperature: 0 },
        }, { timeout: model === MODELS[MODELS.length - 1] ? 60000 : 40000 });
        const res = await m.generateContent(content);
        return JSON.parse(res.response.text());
      } catch (e) {
        lastErr = e;
        // Only fall back for "busy / unavailable / retired model"; other errors won't improve.
        if (!/\b(500|503|504|404|429)\b|overloaded|high demand|no longer available|UNAVAILABLE|timed? ?out|abort/i.test(String(e.message))) break;
      }
    }
    throw lastErr;
  }

  async function read(file) {
    const part = await prepare(file);
    const json = await ask(prompt(), schema, [part]);
    return { preview: part.preview, tourName: (json.tourName || '').trim(), shows: clean(json.shows || []) };
  }

  const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  function clean(shows) {
    return shows
      .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date || ''))
      .map((s) => {
        // No year on the flyer means an upcoming show: never land on a date that's already past.
        let date = s.date;
        if (!s.yearPrinted) {
          const cutoff = U.addDays(U.today(), -2);
          for (let i = 0; i < 3 && date < cutoff; i++) date = String(+date.slice(0, 4) + 1) + date.slice(4);
        }
        s = Object.assign({}, s, { date });
        const city = (s.city || '').trim();
        const region = (s.state || '').trim() || (s.country || '').trim();
        const printed = (s.printedWeekday || '').trim().slice(0, 3).toUpperCase();
        const actual = DOW[U.parseDate(s.date).getDay()];
        return {
          date: s.date,
          city: city && region && !city.includes(',') ? `${city}, ${region}` : city,
          venue: (s.venue || '').trim(),
          notes: (s.notes || '').trim(),
          weekdayMismatch: printed && DOW.includes(printed) && printed !== actual ? printed : '',
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  window.Flyer = { read, friendly, ask, prepare };
})();
