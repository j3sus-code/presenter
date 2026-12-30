"""Writes rich.pptx, the PowerPoint file the import tests read. Needs python-pptx 1.0.2: python make-pptx.py"""
import copy, io, struct, zlib
from lxml import etree
from pptx import Presentation
from pptx.chart.data import CategoryChartData, XyChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

deck = Presentation()
deck.slide_width, deck.slide_height = Inches(13.333), Inches(7.5)
blank = deck.slide_layouts[6]


def png(r, g, b):
    row = b'\0' + bytes([r, g, b]) * 16
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    return io.BytesIO(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 16, 9, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(row * 9)) + chunk(b'IEND', b''))


def label(slide, text, x, y, w=4, h=1, size=24):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    box.text_frame.text = text
    box.text_frame.paragraphs[0].runs[0].font.size = Pt(size)
    return box


# 1: a table with a merged head and one coloured cell
s = deck.slides.add_slide(deck.slide_layouts[5])
s.shapes.title.text = 'Цуглааны хуваарь'
t = s.shapes.add_table(4, 3, Inches(1.5), Inches(2), Inches(10), Inches(4)).table
t.cell(0, 0).merge(t.cell(0, 1))
for (r, c), text in {(0, 0): 'Өдөр ба цаг', (0, 2): 'Хаана', (1, 0): 'Ням', (1, 1): '10:00', (1, 2): 'Их танхим', (2, 0): 'Лхагва', (2, 1): '19:00', (2, 2): 'Доод танхим', (3, 0): 'Баасан', (3, 1): '18:30', (3, 2): 'Залуучууд'}.items():
    t.cell(r, c).text = text
t.cell(3, 2).fill.solid()
t.cell(3, 2).fill.fore_color.rgb = RGBColor(0xC0, 0x39, 0x2B)
s.notes_slide.notes_text_frame.text = 'Зарлалыг унших'

# 2-5: charts
data = CategoryChartData()
data.categories = ['2023', '2024', '2025']
data.add_series('Насанд хүрэгчид', (120, 135, 160))
data.add_series('Хүүхэд', (45, 60, 72))
s = deck.slides.add_slide(blank)
s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.5), Inches(0.5), Inches(6), Inches(6), data).chart.has_title = True
s.shapes[0].chart.chart_title.text_frame.text = 'Ирц'
s.shapes.add_chart(XL_CHART_TYPE.BAR_STACKED, Inches(6.8), Inches(0.5), Inches(6), Inches(6), data)
s = deck.slides.add_slide(blank)
line = CategoryChartData()
line.categories = ['1-р сар', '2-р сар', '3-р сар', '4-р сар']
line.add_series('Өргөл', (2.5, None, -1.2, 4.75))
s.shapes.add_chart(XL_CHART_TYPE.LINE_MARKERS, Inches(0.5), Inches(0.5), Inches(6), Inches(6), line)
pie = CategoryChartData(number_format='0%')
pie.categories = ['Туслалцаа', 'Байр', 'Бусад']
pie.add_series('Зардал', (0.5, 0.3, 0.2))
s.shapes.add_chart(XL_CHART_TYPE.PIE, Inches(6.8), Inches(0.5), Inches(6), Inches(6), pie)
xy = XyChartData()
points = xy.add_series('x')
points.add_data_point(1, 2)
points.add_data_point(2, 4)
s = deck.slides.add_slide(blank)
label(s, 'Scatter below', 1, 0.3)
s.shapes.add_chart(XL_CHART_TYPE.XY_SCATTER, Inches(1), Inches(1.5), Inches(8), Inches(5), xy)

# 5: a turned group on a gradient, with an arrow and a line
s = deck.slides.add_slide(blank)
fill = s.background.fill
fill.gradient()
fill.gradient_angle = 90
fill.gradient_stops[0].color.rgb, fill.gradient_stops[1].color.rgb = RGBColor(0x0B, 0x3B, 0x47), RGBColor(0xF3, 0xBE, 0x45)
group = s.shapes.add_group_shape()
a = group.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(4), Inches(3), Inches(2), Inches(1))
a.text_frame.text = 'Зүүн'
b = group.shapes.add_shape(MSO_SHAPE.OVAL, Inches(8), Inches(3), Inches(2), Inches(1))
b.fill.solid()
b.fill.fore_color.rgb = RGBColor(0x2E, 0xCC, 0x71)
group.rotation = 90
line = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(1), Inches(6), Inches(4), Inches(2))
line.line.color.rgb, line.line.width = RGBColor(255, 255, 255), Pt(6)
s.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Inches(10), Inches(6), Inches(2), Inches(1))

# 6: a picture as background, hidden
s = deck.slides.add_slide(blank)
label(s, 'Hidden slide', 1, 1)
_, rel = s.part.get_or_add_image_part(png(40, 90, 160))
cSld = s._element.find(qn('p:cSld'))
cSld.insert(0, etree.fromstring(f'<p:bg xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:bgPr><a:blipFill><a:blip r:embed="{rel}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>'))
s._element.set('show', '0')

# 7: three clicks: a list line by line, then a box together with a picture; a fourth click makes the box leave
s = deck.slides.add_slide(blank)
label(s, 'Итгэл, найдвар, хайр', 1, 0.5, 8, 1, 40)
points = label(s, 'Итгэл', 1, 2, 6, 3, 32)
for text in ['Найдвар', 'Хайр']:
    p = points.text_frame.add_paragraph()
    p.text = text
    p.runs[0].font.size = Pt(32)
box = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(8), Inches(2), Inches(4), Inches(1.5))
box.text_frame.text = '1 Коринт 13:13'
picture = s.shapes.add_picture(png(200, 80, 40), Inches(8), Inches(4), Inches(4), Inches(2.25))
ids = iter(range(3, 999))


def effect(node, preset, target):
    n = next(ids)
    return f'<p:par><p:cTn id="{n}" presetID="1" presetClass="{preset}" presetSubtype="0" fill="hold" nodeType="{node}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="{next(ids)}" dur="1" fill="hold"/><p:tgtEl>{target}</p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="{"visible" if preset == "entr" else "hidden"}"/></p:to></p:set></p:childTnLst></p:cTn></p:par>'


def click(*effects):
    return f'<p:par><p:cTn id="{next(ids)}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="{next(ids)}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>{"".join(effects)}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>'


whole = lambda shape: f'<p:spTgt spid="{shape.shape_id}"/>'
row = lambda n: f'<p:spTgt spid="{points.shape_id}"><p:txEl><p:pRg st="{n}" end="{n}"/></p:txEl></p:spTgt>'
steps = click(effect('clickEffect', 'entr', row(1))) + click(effect('clickEffect', 'entr', row(2))) + click(effect('clickEffect', 'entr', whole(box)), effect('withEffect', 'entr', whole(picture))) + click(effect('clickEffect', 'exit', whole(box)))
s._element.append(etree.fromstring(f'<p:timing xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{steps}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'))

deck.save('rich.pptx')
