package reportexport

import (
	"bytes"
	"fmt"
	"strings"
	"time"

	"github.com/jung-kurt/gofpdf"
	"github.com/xuri/excelize/v2"
)

// OrientationMetaKey lets a report choose its page orientation ("Portrait" or "Landscape").
// Without it, reports with more than 6 columns print landscape.
const OrientationMetaKey = "Orientation"

// SummaryMetaKey is a one-line summary (e.g. head counts) shown in a band under the report title.
const SummaryMetaKey = "Summary"

const excelPaperA4 = 9

// isPortrait resolves the page orientation from meta, falling back to the column-count rule.
func isPortrait(meta map[string]string, columnCount int) bool {
	for k, v := range meta {
		if strings.EqualFold(strings.TrimSpace(k), OrientationMetaKey) {
			switch strings.ToLower(strings.TrimSpace(v)) {
			case "portrait", "p":
				return true
			case "landscape", "l":
				return false
			}
		}
	}
	return columnCount <= 6
}

func metaValue(meta map[string]string, key string) string {
	for k, v := range meta {
		if strings.EqualFold(strings.TrimSpace(k), key) {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

// applyExcelPageSetup prints the sheet on A4 in the chosen orientation, one page wide, with the column
// header repeated on every printed page and page numbers in the footer.
func applyExcelPageSetup(f *excelize.File, sheet string, portrait bool, headerRow int) {
	orientation := "landscape"
	if portrait {
		orientation = "portrait"
	}
	size, fitWidth, fitHeight := excelPaperA4, 1, 0
	_ = f.SetPageLayout(sheet, &excelize.PageLayoutOptions{
		Size:        &size,
		Orientation: &orientation,
		FitToWidth:  &fitWidth,
		FitToHeight: &fitHeight,
	})
	fitToPage := true
	_ = f.SetSheetProps(sheet, &excelize.SheetPropsOptions{FitToPage: &fitToPage})

	leftM, rightM, topM, bottomM, headerM, footerM := 0.4, 0.4, 0.5, 0.6, 0.2, 0.25
	centered := true
	_ = f.SetPageMargins(sheet, &excelize.PageLayoutMarginsOptions{
		Left: &leftM, Right: &rightM, Top: &topM, Bottom: &bottomM, Header: &headerM, Footer: &footerM,
		Horizontally: &centered,
	})
	_ = f.SetHeaderFooter(sheet, &excelize.HeaderFooterOptions{
		OddFooter: "&L&8&K6B7280Generated &D &T&R&8&K6B7280Page &P of &N",
	})
	if headerRow > 0 {
		_ = f.SetDefinedName(&excelize.DefinedName{
			Name:     "_xlnm.Print_Titles",
			RefersTo: fmt.Sprintf("'%s'!$%d:$%d", strings.ReplaceAll(sheet, "'", "''"), headerRow, headerRow),
			Scope:    sheet,
		})
	}
}

// statusTone groups attendance statuses into colors: good, warning, bad, leave, off.
func statusTone(value string) string {
	v := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(value), " ", ""))
	switch {
	case v == "":
		return ""
	case strings.Contains(v, "withoutpay"), strings.HasPrefix(v, "absent"):
		return "bad"
	case strings.Contains(v, "present"):
		return "good"
	case strings.HasPrefix(v, "late"), strings.Contains(v, "earlyout"), strings.Contains(v, "halfday"), strings.Contains(v, "missing"):
		return "warning"
	case strings.HasPrefix(v, "leave"), strings.HasSuffix(v, "leave"):
		return "leave"
	case strings.Contains(v, "off"), strings.Contains(v, "holiday"), strings.Contains(v, "weekend"):
		return "off"
	default:
		return ""
	}
}

var statusToneHex = map[string]string{
	"good":    "15803D",
	"warning": "B45309",
	"bad":     "B91C1C",
	"leave":   "1D4ED8",
	"off":     "6B7280",
}

func statusToneRGB(tone string) (int, int, int, bool) {
	hex, ok := statusToneHex[tone]
	if !ok {
		return 0, 0, 0, false
	}
	var r, g, b int
	_, _ = fmt.Sscanf(hex, "%02x%02x%02x", &r, &g, &b)
	return r, g, b, true
}

func statusColumnIndex(columns []string) int {
	for i, c := range columns {
		if strings.EqualFold(strings.TrimSpace(c), "Status") {
			return i
		}
	}
	return -1
}

// keepCodeColumnsAsText stops identifier columns (employee ID, card, punch number) being shown as amounts
// such as "100,007".
func keepCodeColumnsAsText(columns []string, numeric, decimal []bool) {
	for i, c := range columns {
		switch strings.ToLower(strings.ReplaceAll(strings.TrimSpace(c), " ", "")) {
		case "id", "employeeid", "empid", "card", "cardno", "employeecard", "punch", "punchno", "punchnumber", "code":
			numeric[i], decimal[i] = false, false
		}
	}
}

// isCenteredColumn marks short fixed-width columns (times, shift) that read best centered.
func isCenteredColumn(header string) bool {
	switch strings.ToLower(strings.TrimSpace(header)) {
	case "in", "out", "in time", "out time", "shift":
		return true
	}
	return false
}

func hexRGB(hex string, fallback [3]int) (int, int, int) {
	hex = strings.TrimPrefix(strings.TrimSpace(hex), "#")
	var r, g, b int
	if n, err := fmt.Sscanf(hex, "%02x%02x%02x", &r, &g, &b); err != nil || n != 3 {
		return fallback[0], fallback[1], fallback[2]
	}
	return r, g, b
}

// BuildGroupedPDF prints one workbook sheet as an A4 PDF: rows in labeled group bands, the column header
// and current group repeated after each page break, colored statuses, a grand total and "Page x of y".
func BuildGroupedPDF(letterhead ReportLetterhead, spec WorkbookSheet, meta map[string]string) ([]byte, error) {
	columns := spec.Columns
	if len(columns) == 0 {
		return nil, fmt.Errorf("columns are required for PDF export")
	}
	allRows := flattenGroupRows(spec.Groups)
	if len(allRows) > DefaultMaxRows {
		return nil, fmt.Errorf("%w (max %d, got %d)", ErrTooManyRows, DefaultMaxRows, len(allRows))
	}

	orientation := "L"
	if isPortrait(meta, len(columns)) {
		orientation = "P"
	}
	pdf := gofpdf.New(orientation, "mm", "A4", "")
	pdf.SetMargins(10, 10, 10)
	pdf.SetAutoPageBreak(false, 14)
	pdf.AliasNbPages("{nb}")
	generated := time.Now().Format("02 Jan 2006 15:04")
	pdf.SetFooterFunc(func() {
		pdf.SetY(-10)
		pdf.SetDrawColor(209, 213, 219)
		left, _, right, _ := pdf.GetMargins()
		w, _ := pdf.GetPageSize()
		pdf.Line(left, pdf.GetY(), w-right, pdf.GetY())
		pdf.SetFont("Helvetica", "", 7)
		pdf.SetTextColor(107, 114, 128)
		pdf.CellFormat((w-left-right)/2, 6, "Generated "+generated, "", 0, "L", false, 0, "")
		pdf.CellFormat((w-left-right)/2, 6, fmt.Sprintf("Page %d of {nb}", pdf.PageNo()), "", 0, "R", false, 0, "")
	})
	pdf.AddPage()

	// The core Helvetica font is Windows-1252: convert UTF-8 text ("•", "—", accents) so it prints correctly.
	tr := pdf.UnicodeTranslatorFromDescriptor("")
	if strings.TrimSpace(spec.Title) != "" {
		letterhead.ReportTitle = strings.TrimSpace(spec.Title)
	}
	letterhead.CompanyName = tr(letterhead.CompanyName)
	letterhead.CompanyAddress = tr(letterhead.CompanyAddress)
	letterhead.ReportTitle = tr(letterhead.ReportTitle)
	writePDFLetterhead(pdf, letterhead)

	pageW, pageH := pdf.GetPageSize()
	left, _, right, _ := pdf.GetMargins()
	usableW := pageW - left - right
	bottomLimit := pageH - 16

	if summary := metaValue(meta, SummaryMetaKey); summary != "" {
		pdf.SetFillColor(241, 245, 249)
		pdf.SetDrawColor(203, 213, 225)
		pdf.SetTextColor(30, 41, 59)
		pdf.SetFont("Helvetica", "B", 8.5)
		pdf.CellFormat(usableW, 8, tr(summary), "1", 1, "C", true, 0, "")
		pdf.Ln(3)
	}

	numericCols, decimalCols := columnKinds(len(columns), allRows)
	keepCodeColumnsAsText(columns, numericCols, decimalCols)
	totalCols := totalColumns(columns, numericCols, decimalCols, meta)
	colWidths := pdfColumnWidths(columns, allRows, usableW)
	statusCol := statusColumnIndex(columns)
	bandR, bandG, bandB := hexRGB(spec.HeaderColor, [3]int{226, 232, 240})

	const headerH, rowH, bandH = 7.0, 5.6, 6.2

	drawHeader := func() {
		pdf.SetFont("Helvetica", "B", 7.5)
		pdf.SetFillColor(30, 58, 95)
		pdf.SetTextColor(255, 255, 255)
		pdf.SetDrawColor(30, 58, 95)
		for ci, col := range columns {
			pdf.CellFormat(colWidths[ci], headerH, tr(trimCell(col, int(colWidths[ci]/1.6))), "1", 0, "C", true, 0, "")
		}
		pdf.Ln(-1)
	}
	drawBand := func(label string) {
		pdf.SetFont("Helvetica", "B", 8)
		pdf.SetFillColor(bandR, bandG, bandB)
		pdf.SetTextColor(17, 24, 39)
		pdf.SetDrawColor(209, 213, 219)
		pdf.CellFormat(usableW, bandH, tr("  "+label), "1", 1, "L", true, 0, "")
	}
	newPage := func(currentBand string) {
		pdf.AddPage()
		drawHeader()
		if currentBand != "" {
			drawBand(currentBand + " (continued)")
		}
	}

	drawHeader()
	for _, group := range spec.Groups {
		label := strings.TrimSpace(group.Label)
		// Keep a band with at least two of its rows.
		if pdf.GetY()+bandH+2*rowH > bottomLimit {
			newPage("")
		}
		if label != "" {
			drawBand(label)
		}
		for ri, row := range group.Rows {
			if pdf.GetY()+rowH > bottomLimit {
				newPage(label)
			}
			zebra := ri%2 == 1
			pdf.SetFillColor(243, 246, 250)
			pdf.SetDrawColor(226, 232, 240)
			for ci := range columns {
				val := ""
				if ci < len(row) {
					val = strings.TrimSpace(row[ci])
				}
				align := "L"
				if numericCols[ci] {
					if n, _, ok := parseNumericCell(val); ok {
						val = formatAmount(n, decimalCols[ci])
						align = "R"
					}
				}
				pdf.SetFont("Helvetica", "", 7)
				pdf.SetTextColor(17, 24, 39)
				if ci == statusCol {
					align = "C"
					if r, g, b, ok := statusToneRGB(statusTone(val)); ok {
						pdf.SetFont("Helvetica", "B", 7)
						pdf.SetTextColor(r, g, b)
					}
				}
				if (ci == 0 && numericCols[ci]) || isCenteredColumn(columns[ci]) {
					align = "C"
				}
				pdf.CellFormat(colWidths[ci], rowH, tr(trimCell(val, int(colWidths[ci]/1.45))), "1", 0, align, zebra, 0, "")
			}
			pdf.Ln(-1)
		}
	}

	if len(allRows) > 0 {
		if pdf.GetY()+7 > bottomLimit {
			newPage("")
		}
		sums := sumColumns(allRows, totalCols)
		pdf.SetFont("Helvetica", "B", 7.5)
		pdf.SetFillColor(232, 238, 246)
		pdf.SetTextColor(17, 24, 39)
		pdf.SetDrawColor(30, 58, 95)
		labelW := 0.0
		firstTotal := len(columns)
		for ci := range columns {
			if totalCols[ci] {
				firstTotal = ci
				break
			}
			labelW += colWidths[ci]
		}
		pdf.CellFormat(labelW, 7, fmt.Sprintf("  Total employees: %d", len(allRows)), "1", 0, "L", true, 0, "")
		for ci := firstTotal; ci < len(columns); ci++ {
			val := ""
			if totalCols[ci] {
				val = formatAmount(sums[ci], decimalCols[ci])
			}
			pdf.CellFormat(colWidths[ci], 7, val, "1", 0, "R", true, 0, "")
		}
		pdf.Ln(-1)
	}

	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
