"""Genera las imágenes de la demo: logo de la clínica, fotos de progreso
(siluetas ilustradas, no personas reales) y una imagen de ejercicio."""
import os, sys
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "img")
os.makedirs(OUT, exist_ok=True)
GREEN = (22, 163, 74)
DARK = (20, 83, 45)
LIGHT = (220, 252, 231)

def leaf(d, cx, cy, length, width, angle, fill):
    import math
    pts = []
    for i in range(0, 61):
        t = i / 60
        x = (t - 0.5) * length
        y = math.sin(math.pi * t) * width / 2
        pts.append((x, y))
    pts += [(x, -y) for (x, y) in reversed(pts)]
    a = math.radians(angle)
    d.polygon([(cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)) for x, y in pts], fill=fill)

def logo():
    s = 512
    im = Image.new("RGBA", (s * 2, s * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse((32, 32, 2 * s - 32, 2 * s - 32), fill=GREEN)
    d.rounded_rectangle((496, 520, 528, 820), radius=16, fill=(255, 255, 255))
    leaf(d, 380, 470, 300, 150, 35, (255, 255, 255))
    leaf(d, 655, 400, 360, 180, -40, (255, 255, 255))
    leaf(d, 655, 400, 250, 40, -40, GREEN)
    leaf(d, 380, 470, 200, 30, 35, GREEN)
    im = im.resize((s, s), Image.LANCZOS)
    im.save(os.path.join(OUT, "logo.png"))

def silhouette(name, waist, belly, bg, pose="front"):
    w, h = 720, 960
    im = Image.new("RGB", (w, h), bg)
    d = ImageDraw.Draw(im)
    # piso y pared
    d.rectangle((0, int(h * 0.82), w, h), fill=tuple(max(0, c - 18) for c in bg))
    cx = w // 2
    body = (70, 90, 110)
    # cabeza
    d.ellipse((cx - 55, 90, cx + 55, 210), fill=body)
    d.rectangle((cx - 22, 200, cx + 22, 240), fill=body)
    # torso: hombros fijos, cintura y abdomen según el avance
    sh = 150
    d.polygon([(cx - sh, 250), (cx + sh, 250), (cx + waist + belly, 470), (cx + waist, 560), (cx - waist, 560), (cx - waist - belly, 470)], fill=body)
    d.ellipse((cx - sh - 10, 235, cx - sh + 60, 300), fill=body)
    d.ellipse((cx + sh - 60, 235, cx + sh + 10, 300), fill=body)
    # brazos
    d.polygon([(cx - sh - 5, 260), (cx - sh + 35, 270), (cx - waist - belly - 20, 560), (cx - waist - belly - 60, 555)], fill=body)
    d.polygon([(cx + sh + 5, 260), (cx + sh - 35, 270), (cx + waist + belly + 20, 560), (cx + waist + belly + 60, 555)], fill=body)
    # piernas
    d.polygon([(cx - waist, 550), (cx - 8, 550), (cx - 20, 800), (cx - 75, 800)], fill=body)
    d.polygon([(cx + waist, 550), (cx + 8, 550), (cx + 20, 800), (cx + 75, 800)], fill=body)
    d.ellipse((cx - 90, 790, cx - 15, 815), fill=body)
    d.ellipse((cx + 15, 790, cx + 90, 815), fill=body)
    if pose == "side":
        d.rectangle((0, 0, 40, h), fill=bg)
    im = im.filter(ImageFilter.GaussianBlur(1.2))
    im.save(os.path.join(OUT, name), "JPEG", quality=85)

def exercise():
    w, h = 800, 600
    im = Image.new("RGB", (w, h), LIGHT)
    d = ImageDraw.Draw(im)
    body = DARK
    # persona en sentadilla con mancuernas (ilustración simple)
    d.ellipse((360, 90, 440, 170), fill=body)
    d.polygon([(370, 175), (430, 175), (470, 330), (330, 330)], fill=body)
    d.polygon([(340, 320), (400, 330), (300, 420), (250, 400)], fill=body)
    d.polygon([(460, 320), (400, 330), (500, 420), (550, 400)], fill=body)
    d.polygon([(250, 400), (300, 420), (300, 520), (260, 520)], fill=body)
    d.polygon([(550, 400), (500, 420), (500, 520), (540, 520)], fill=body)
    for x in (300, 500):
        d.rounded_rectangle((x - 50, 250, x + 50, 270), radius=8, fill=GREEN)
        d.rectangle((x - 60, 235, x - 40, 285), fill=GREEN)
        d.rectangle((x + 40, 235, x + 60, 285), fill=GREEN)
    d.rectangle((0, 520, w, h), fill=(187, 247, 208))
    im.save(os.path.join(OUT, "ejercicio-sentadilla-goblet.jpg"), "JPEG", quality=88)

logo()
# De la primera a la última: cintura y abdomen bajan
for i, (waist, belly) in enumerate([(118, 42), (110, 32), (102, 22), (95, 14)], start=1):
    silhouette(f"foto-frente-{i}.jpg", waist, belly, (236, 240, 243))
silhouette("foto-lado-1.jpg", 112, 40, (240, 237, 232), "side")
silhouette("foto-lado-2.jpg", 96, 16, (240, 237, 232), "side")
exercise()
print("ok", sorted(os.listdir(OUT)))

def lab_pdf():
    from PIL import ImageFont
    w, h = 1240, 1754
    im = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype("DejaVuSans.ttf", 30)
        big = ImageFont.truetype("DejaVuSans-Bold.ttf", 44)
        small = ImageFont.truetype("DejaVuSans.ttf", 24)
    except OSError:
        font = big = small = ImageFont.load_default()
    d.rectangle((0, 0, w, 150), fill=(14, 116, 144))
    d.text((60, 45), "Laboratorio Clínico de Ejemplo", font=big, fill=(255, 255, 255))
    d.text((60, 200), "Paciente: Carlos Rojas (datos de demostración)", font=font, fill=(30, 30, 30))
    d.text((60, 250), "Fecha de toma: 10/08/2026      Ayuno: 12 horas", font=font, fill=(30, 30, 30))
    d.text((60, 330), "PERFIL DE LÍPIDOS Y GLICEMIA", font=big, fill=(14, 116, 144))
    rows = [("Colesterol total", "238 mg/dL", "< 200"), ("Colesterol LDL", "162 mg/dL", "< 130"), ("Colesterol HDL", "41 mg/dL", "> 40"),
            ("Triglicéridos", "176 mg/dL", "< 150"), ("Glicemia en ayunas", "98 mg/dL", "70 - 100"), ("Hemoglobina glicosilada", "5,6 %", "< 5,7")]
    y = 420
    d.text((60, y), "Prueba", font=font, fill=(90, 90, 90)); d.text((620, y), "Resultado", font=font, fill=(90, 90, 90)); d.text((900, y), "Referencia", font=font, fill=(90, 90, 90))
    y += 60
    for name, val, ref in rows:
        d.line((60, y - 10, w - 60, y - 10), fill=(220, 220, 220), width=2)
        d.text((60, y), name, font=font, fill=(30, 30, 30)); d.text((620, y), val, font=font, fill=(30, 30, 30)); d.text((900, y), ref, font=font, fill=(30, 30, 30))
        y += 70
    d.text((60, h - 120), "Documento ficticio generado para la demostración del sistema.", font=small, fill=(120, 120, 120))
    im.save(os.path.join(OUT, "examen-lipidos.pdf"), "PDF", resolution=150)

lab_pdf()
with open(os.path.join(OUT, "inbody-carlos.csv"), "w", encoding="utf-8") as f:
    f.write("Fecha,Peso(kg),Estatura(cm),Masa musculo esqueletica(kg),Porcentaje de grasa corporal(%),Agua corporal total(L),Nivel de grasa visceral,Tasa metabolica basal(kcal),Puntuacion InBody\n")
    f.write("2026.12.21 17:40,84.3,176,37.9,21.2,47.6,8,1786,76\n")
with open(os.path.join(OUT, "inbody-jose.csv"), "w", encoding="utf-8") as f:
    f.write("Fecha,Peso(kg),Estatura(cm),Masa musculo esqueletica(kg),Porcentaje de grasa corporal(%),Agua corporal total(L),Nivel de grasa visceral,Tasa metabolica basal(kcal),Puntuacion InBody\n")
    f.write("2026.12.23 07:10,76.0,180,36.1,13.4,48.2,4,1802,82\n")
print("ok extras")
