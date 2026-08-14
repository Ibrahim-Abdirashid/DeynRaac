# DeynRaac Odoo Smart Downloader

Chrome/Edge Manifest V3 extension for Odoo Partner Ledger downloads. It supports
single-customer form pages and multi-selected list/kanban pages without depending
on one Odoo version's CSS classes.

## Install for development

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select this directory.
4. Open Odoo, select a customer or several customers, then click the extension's
   **Capture** button before exporting/downloading the Partner Ledger PDF files.
5. Download the manifest from the extension and upload it together with the PDF
   files in DeynRaac's **Import Odoo Data** page.

The extension renames verified files and creates `deynraac-manifest.json`. For a
bulk download, ownership is accepted only when Odoo's download URL identifies the
record. Anything ambiguous is marked `NEEDS_REVIEW`; file order and balance values
are deliberately never used to guess ownership.
