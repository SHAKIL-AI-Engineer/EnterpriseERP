package reportexport

import (
	"bytes"
	"fmt"
	"strings"

	"github.com/xuri/excelize/v2"
)

// WorkbookGroup is a labeled block of rows on one worksheet tab.
type WorkbookGroup struct {
	Label string
	Rows  [][]string
}

// WorkbookSheet is one tab in a multi-sheet attendance export.
type WorkbookSheet struct {
	Name        string
	Title       string
	HeaderColor string
	Columns     []string
	Groups      []WorkbookGroup
}

func BuildXLSXWorkbook(baseLetterhead ReportLetterhead, sheets []WorkbookSheet, meta map[string]string) ([]byte, error) {
	return BuildXLSXWorkbookWithOptions(baseLetterhead, sheets, meta, DefaultOptions())
}

func BuildXLSXWorkbookWithOptions(baseLetterhead ReportLetterhead, sheets []WorkbookSheet, meta map[string]string, opts ExportOptions) ([]byte, error) {
	if len(sheets) == 0 {
		return nil, fmt.Errorf("at least one sheet is required")
	}
	maxRows := opts.MaxRows
	if maxRows <= 0 {
		maxRows = DefaultMaxRows
	}

	totalRows := 0
	for _, sheet := range sheets {
		for _, group := range sheet.Groups {
			totalRows += len(group.Rows)
		}
	}
	if totalRows > maxRows {
		return nil, fmt.Errorf("%w (max %d, got %d)", ErrTooManyRows, maxRows, totalRows)
	}

	f := excelize.NewFile()
	defaultName := f.GetSheetName(0)

	for i, spec := range sheets {
		if len(spec.Columns) == 0 {
			return nil, fmt.Errorf("sheet %q requires columns", spec.Name)
		}
		tab := safeSheetTabName(spec.Name)
		if i == 0 {
			_ = f.SetSheetName(defaultName, tab)
		} else {
			_, _ = f.NewSheet(tab)
		}

		letterhead := baseLetterhead
		if strings.TrimSpace(spec.Title) != "" {
			letterhead.ReportTitle = strings.TrimSpace(spec.Title)
		}
		headerColor := strings.TrimSpace(spec.HeaderColor)
		if headerColor == "" {
			headerColor = "D9EAF7"
		}
		if err := writeWorkbookSheet(f, tab, letterhead, spec, headerColor, meta); err != nil {
			return nil, err
		}
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func writeWorkbookSheet(f *excelize.File, sheet string, letterhead ReportLetterhead, spec WorkbookSheet, headerColor string, meta map[string]string) error {
	columns := spec.Columns
	lastCol, _ := excelize.ColumnNumberToName(len(columns))
	portrait := isPortrait(meta, len(columns))

	allRows := flattenGroupRows(spec.Groups)
	numericCols, decimalCols := columnKinds(len(columns), allRows)
	keepCodeColumnsAsText(columns, numericCols, decimalCols)
	totalCols := totalColumns(columns, numericCols, decimalCols, meta)
	statusCol := statusColumnIndex(columns)

	maxWidth := MaxColWidth
	if portrait {
		maxWidth = 30
	}
	for i, width := range autoColumnWidths(columns, allRows) {
		if i == 0 && numericCols[0] {
			width = 6
		} else if width > maxWidth {
			width = maxWidth
		} else if width < 8 {
			width = 8
		}
		col, _ := excelize.ColumnNumberToName(i + 1)
		_ = f.SetColWidth(sheet, col, col, width)
	}

	st := newTableStyles(f)
	border := []excelize.Border{
		{Type: "left", Color: tableBorderColor, Style: 1},
		{Type: "right", Color: tableBorderColor, Style: 1},
		{Type: "top", Color: tableBorderColor, Style: 1},
		{Type: "bottom", Color: tableBorderColor, Style: 1},
	}
	mk := func(s excelize.Style) int {
		id, _ := f.NewStyle(&s)
		return id
	}
	groupStyle := mk(excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "111827", Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{headerColor}, Pattern: 1},
		Alignment: &excelize.Alignment{Horizontal: "left", Vertical: "center", Indent: 1},
		Border:    border,
	})
	summaryStyle := mk(excelize.Style{
		Font:      &excelize.Font{Bold: true, Color: "1E293B", Size: 10},
		Fill:      excelize.Fill{Type: "pattern", Color: []string{"F1F5F9"}, Pattern: 1},
		Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center", WrapText: true},
		Border: []excelize.Border{
			{Type: "top", Color: "CBD5E1", Style: 1},
			{Type: "bottom", Color: "CBD5E1", Style: 1},
		},
	})
	centered := func(zebra bool) int {
		s := excelize.Style{Border: border, Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"}}
		if zebra {
			s.Fill = excelize.Fill{Type: "pattern", Color: []string{tableZebraFill}, Pattern: 1}
		}
		return mk(s)
	}
	centerPlain, centerZebra := centered(false), centered(true)
	statusStyles := map[string][2]int{}
	for tone, hex := range statusToneHex {
		plain := excelize.Style{Border: border, Font: &excelize.Font{Bold: true, Color: hex},
			Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center"}}
		zebra := plain
		zebra.Fill = excelize.Fill{Type: "pattern", Color: []string{tableZebraFill}, Pattern: 1}
		statusStyles[tone] = [2]int{mk(plain), mk(zebra)}
	}

	rowIndex := writeExcelLetterhead(f, sheet, lastCol, letterhead)
	if summary := metaValue(meta, SummaryMetaKey); summary != "" {
		writeExcelCenteredMergedRow(f, sheet, rowIndex, letterheadSpanCol(lastCol), summary, summaryStyle, 22)
		rowIndex++
	}
	rowIndex++ // breathing room above the table

	for i, header := range columns {
		cell, _ := excelize.CoordinatesToCellName(i+1, rowIndex)
		_ = f.SetCellValue(sheet, cell, header)
	}
	_ = f.SetCellStyle(sheet, fmt.Sprintf("A%d", rowIndex), fmt.Sprintf("%s%d", lastCol, rowIndex), st.header)
	_ = f.SetRowHeight(sheet, rowIndex, 24)
	headerRow := rowIndex
	_ = f.AutoFilter(sheet, fmt.Sprintf("A%d:%s%d", rowIndex, lastCol, rowIndex), nil)
	rowIndex++

	for _, group := range spec.Groups {
		if strings.TrimSpace(group.Label) != "" {
			topLeft := fmt.Sprintf("A%d", rowIndex)
			endCell := fmt.Sprintf("%s%d", lastCol, rowIndex)
			_ = f.SetCellValue(sheet, topLeft, group.Label)
			_ = f.MergeCell(sheet, topLeft, endCell)
			_ = f.SetCellStyle(sheet, topLeft, endCell, groupStyle)
			_ = f.SetRowHeight(sheet, rowIndex, 20)
			rowIndex++
		}
		for ri, row := range group.Rows {
			zebra := ri%2 == 1
			for ci := range columns {
				value := ""
				if ci < len(row) {
					value = row[ci]
				}
				cell, _ := excelize.CoordinatesToCellName(ci+1, rowIndex)
				switch {
				case ci == statusCol:
					_ = f.SetCellValue(sheet, cell, value)
					style := centerPlain
					if zebra {
						style = centerZebra
					}
					if pair, ok := statusStyles[statusTone(value)]; ok {
						style = pair[0]
						if zebra {
							style = pair[1]
						}
					}
					_ = f.SetCellStyle(sheet, cell, cell, style)
				case isCenteredColumn(columns[ci]):
					_ = f.SetCellValue(sheet, cell, value)
					if zebra {
						_ = f.SetCellStyle(sheet, cell, cell, centerZebra)
					} else {
						_ = f.SetCellStyle(sheet, cell, cell, centerPlain)
					}
				case ci == 0 && numericCols[0]:
					if n, _, ok := parseNumericCell(value); ok {
						_ = f.SetCellValue(sheet, cell, n)
					} else {
						_ = f.SetCellValue(sheet, cell, value)
					}
					if zebra {
						_ = f.SetCellStyle(sheet, cell, cell, centerZebra)
					} else {
						_ = f.SetCellStyle(sheet, cell, cell, centerPlain)
					}
				default:
					writeTableCell(f, sheet, cell, value, numericCols[ci], decimalCols[ci], zebra, st)
				}
			}
			rowIndex++
		}
	}

	if len(allRows) > 0 {
		sums := sumColumns(allRows, totalCols)
		for ci := range columns {
			cell, _ := excelize.CoordinatesToCellName(ci+1, rowIndex)
			switch {
			case totalCols[ci]:
				_ = f.SetCellValue(sheet, cell, sums[ci])
				if decimalCols[ci] {
					_ = f.SetCellStyle(sheet, cell, cell, st.totalAmount)
				} else {
					_ = f.SetCellStyle(sheet, cell, cell, st.totalWhole)
				}
			default:
				_ = f.SetCellStyle(sheet, cell, cell, st.totalLabel)
			}
		}
		_ = f.SetCellValue(sheet, fmt.Sprintf("A%d", rowIndex), fmt.Sprintf("Total employees: %d", len(allRows)))
		_ = f.SetRowHeight(sheet, rowIndex, 20)
	}

	_ = f.SetPanes(sheet, &excelize.Panes{
		Freeze:      true,
		Split:       false,
		XSplit:      0,
		YSplit:      headerRow,
		TopLeftCell: fmt.Sprintf("A%d", headerRow+1),
		ActivePane:  "bottomLeft",
	})
	applyExcelPageSetup(f, sheet, portrait, headerRow)
	return nil
}

func flattenGroupRows(groups []WorkbookGroup) [][]string {
	var out [][]string
	for _, g := range groups {
		out = append(out, g.Rows...)
	}
	return out
}

func safeSheetTabName(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return "Report"
	}
	replacer := strings.NewReplacer("/", "-", "\\", "-", "*", "-", "?", "-", ":", "-", "[", "(", "]", ")")
	name = replacer.Replace(name)
	if len(name) > 31 {
		name = name[:31]
	}
	return name
}
