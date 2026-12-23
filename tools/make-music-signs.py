"""Draws the sharp, flat and natural signs used in chord names, bold enough to match Heebo Bold.

Run from the project folder (needs fontTools): python tools/make-music-signs.py
"""
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM = 2048


def polygon(pen, *points):
    pen.moveTo(points[0])
    for p in points[1:]:
        pen.lineTo(p)
    pen.closePath()


def bar(pen, x0, x1, y, thick, rise):
    """A slanted beam from x0 to x1, going up by `rise`. Clockwise."""
    polygon(pen, (x0, y), (x0, y + thick), (x1, y + thick + rise), (x1, y + rise))


def stem(pen, x, width, bottom, top):
    polygon(pen, (x, bottom), (x, top), (x + width, top), (x + width, bottom))


def sharp():
    pen = TTGlyphPen(None)
    stem(pen, 235, 140, -90, 1480)
    stem(pen, 565, 140, 20, 1590)
    bar(pen, 70, 870, 330, 215, 130)
    bar(pen, 70, 870, 825, 215, 130)
    return pen.glyph(), 940


def flat():
    pen = TTGlyphPen(None)
    stem(pen, 90, 150, 0, 1590)
    pen.moveTo((90, 0))
    pen.lineTo((90, 700))
    pen.qCurveTo((270, 930), (480, 930))
    pen.qCurveTo((750, 930), (750, 660))
    pen.qCurveTo((750, 400), (420, 200))
    pen.lineTo((90, 0))
    pen.closePath()
    pen.moveTo((240, 270))
    pen.lineTo((330, 330))
    pen.qCurveTo((525, 470), (525, 630))
    pen.qCurveTo((525, 740), (420, 740))
    pen.qCurveTo((320, 740), (240, 640))
    pen.closePath()
    return pen.glyph(), 810


def natural():
    pen = TTGlyphPen(None)
    stem(pen, 90, 140, 260, 1590)
    stem(pen, 540, 140, -90, 1240)
    bar(pen, 90, 680, 260, 215, 100)
    bar(pen, 90, 680, 825, 215, 100)
    return pen.glyph(), 770


def blank():
    return TTGlyphPen(None).glyph(), 600


drawn = {".notdef": blank(), "flat": flat(), "natural": natural(), "sharp": sharp()}
font = FontBuilder(UPM, isTTF=True)
font.setupGlyphOrder(list(drawn))
font.setupCharacterMap({0x266D: "flat", 0x266E: "natural", 0x266F: "sharp"})
font.setupGlyf({name: glyph for name, (glyph, _) in drawn.items()})
font.setupHorizontalMetrics({name: (width, glyph.xMin if glyph.numberOfContours else 0) for name, (glyph, width) in drawn.items()})
font.setupHorizontalHeader(ascent=2146, descent=-862)
font.setupNameTable({"familyName": "Chord Signs", "styleName": "Bold", "uniqueFontIdentifier": "ChordSigns-Bold", "fullName": "Chord Signs Bold", "psName": "ChordSigns-Bold", "version": "1.0"})
font.setupOS2(sTypoAscender=2146, sTypoDescender=-862, usWinAscent=2146, usWinDescent=862, usWeightClass=700, fsType=0)
font.setupPost()
font.save("src/assets/fonts/MusicSigns.ttf")
