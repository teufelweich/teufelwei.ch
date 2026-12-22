"""Export columns A-H from the Reception Google Sheet as a website-ready CSV."""

import argparse
import csv
import io
from decimal import Decimal
from pathlib import Path
from urllib.request import urlopen


SHEET_URL = (
    "https://docs.google.com/spreadsheets/d/"
    "1XEWioraynsJF0zQR76-BAT83L8p6tgBL8uOeMXMkMbc/gviz/tq"
    "?tqx=out:csv&range=A:I"
)
SOURCE_COLUMNS = (
    "Bedeutsamkeit", "Projektname", "Konzeptstatus", "Beschreibung",
    "Konzepterklaerung", "Icon", "Beschreibungsbilder", "Konsolidierungstag",
    "Eintragsstatus",
)
OUTPUT_COLUMNS = (
    "title", "state", "importance", "description",
    "concept_description", "icon", "description_images", "consolidation_date",
)
STATES = {
    "idea": "idea", "idee": "idea",
    "concept": "concept", "konzept": "concept",
    "wip": "wip", "in arbeit": "wip",
    "realised": "realized", "realized": "realized", "realisiert": "realized",
}


def convert(source, *, include_drafts=False):
    reader = csv.reader(source, strict=True)
    header = tuple(cell.strip() for cell in next(reader, []))
    if header != SOURCE_COLUMNS:
        raise ValueError("Unexpected columns A-I. Check the sheet headers and sharing settings.")

    projects = []
    for row_number, row in enumerate(reader, start=2):
        if not any(cell.strip() for cell in row):
            continue
        if len(row) != len(SOURCE_COLUMNS):
            raise ValueError(f"Sheet row {row_number}: expected nine columns.")
        importance, title, status, description, concept, icon, images, date, publication_status = row
        visibility = publication_status.strip().casefold().replace("\u00f6", "oe")
        if visibility != "veroeffentlicht" and not (include_drafts and visibility == "in bearbeitung"):
            continue
        state = STATES.get(status.strip().casefold())
        if not title.strip() or state is None:
            raise ValueError(f"Sheet row {row_number}: missing project name or unsupported status {status!r}.")
        try:
            weight = Decimal(importance.strip().replace(",", "."))
        except ArithmeticError as error:
            raise ValueError(f"Sheet row {row_number}: invalid importance {importance!r}.") from error
        if not weight.is_finite():
            raise ValueError(f"Sheet row {row_number}: importance must be finite.")
        projects.append((title, state, str(weight), description, concept, icon, images, date))
    return projects


def write_csv(output, projects):
    writer = csv.writer(output)
    writer.writerow(OUTPUT_COLUMNS)
    writer.writerows(projects)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--include-drafts", action="store_true")
    args = parser.parse_args()
    with urlopen(SHEET_URL, timeout=30) as response:
        projects = convert(io.TextIOWrapper(response, encoding="utf-8-sig", newline=""),
                           include_drafts=args.include_drafts)
    if not projects:
        raise SystemExit("Empty project export. Keeping the last successful deployment.")
    with Path("reception/projects.csv").open("w", encoding="utf-8", newline="") as output:
        write_csv(output, projects)
    print(f"Exported {len(projects)} projects.")
