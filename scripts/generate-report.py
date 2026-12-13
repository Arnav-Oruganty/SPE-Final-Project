#!/usr/bin/env python3
"""Render the submission Markdown and local images into a DOCX report."""
from pathlib import Path

import markdown
from docx import Document
from docx.shared import Inches
from lxml import html

root = Path(__file__).resolve().parents[1]
source = root / "docs/Final-Project-Report.md"
document = Document()
tree = html.fragment_fromstring(markdown.markdown(source.read_text(encoding="utf-8")), create_parent=True)

for element in tree:
    if element.tag in {"h1", "h2", "h3"}:
        document.add_heading(element.text_content().strip(), level=int(element.tag[1]))
    elif element.tag == "p":
        pictures = element.findall(".//img")
        if pictures:
            for picture in pictures:
                image_path = (source.parent / picture.get("src")).resolve()
                if not image_path.is_file():
                    raise FileNotFoundError(image_path)
                document.add_picture(str(image_path), width=Inches(6.2))
                document.add_paragraph(picture.get("alt", ""), style="Caption")
        else:
            document.add_paragraph(element.text_content().strip())
    elif element.tag in {"ul", "ol"}:
        for item in element.findall("li"):
            document.add_paragraph(item.text_content().strip(), style="List Bullet" if element.tag == "ul" else "List Number")

document.save(root / "docs/Final-Project-Report.docx")
print("Generated docs/Final-Project-Report.docx")
