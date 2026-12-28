# Escribe variantes de las rutas grabadas con fechas corridas (semanas y días cercanos) para fetch-keys.mjs.
# Uso: python3 -I demo/expand-dates.py <rol> > variantes.txt
import json, re, sys, datetime as dt
role = sys.argv[1]
d = {}
for f in (f'demo/fixtures/{role}.json', f'demo/fixtures/{role}.extra.json'):
    try: d.update(json.load(open(f)))
    except FileNotFoundError: pass
out = set()
D = re.compile(r'(\d{4}-\d{2}-\d{2})')
for k in d:
    if not k.startswith('GET /') or 'date' not in k and 'from=' not in k: continue
    if '/slots' in k: continue
    single = 'date=' in k and 'from=' not in k
    shifts = range(-7, 8) if single else range(-28, 35, 7)
    for s in shifts:
        def sh(m): return (dt.date.fromisoformat(m.group(1)) + dt.timedelta(days=s)).isoformat()
        v = D.sub(sh, k)
        if v not in d: out.add(v)
for v in sorted(out): print(v)
