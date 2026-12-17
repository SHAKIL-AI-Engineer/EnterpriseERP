package reportexport

import (
	"regexp"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"
)

// TotalColumnsMetaKey lists (comma-separated) the column headers to total in a footer row.
// "*" totals every column whose values are all decimal amounts (e.g. "1250.00").
const TotalColumnsMetaKey = "TotalColumns"

var numericCellPattern = regexp.MustCompile(`^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$`)

// parseNumericCell reports whether a cell should be written as a number.
// Codes stay text: leading zeros ("00123"), and long whole numbers such as bank accounts or phone numbers.
func parseNumericCell(value string) (number float64, decimals int, ok bool) {
	v := strings.TrimSpace(value)
	if v == "" || !numericCellPattern.MatchString(v) {
		return 0, 0, false
	}
	digits := strings.TrimPrefix(v, "-")
	intPart, frac, hasFrac := strings.Cut(digits, ".")
	intPart = strings.ReplaceAll(intPart, ",", "")
	if len(intPart) > 1 && intPart[0] == '0' {
		return 0, 0, false
	}
	if !hasFrac && len(intPart) > 9 {
		return 0, 0, false
	}
	n, err := strconv.ParseFloat(strings.ReplaceAll(v, ",", ""), 64)
	if err != nil {
		return 0, 0, false
	}
	return n, len(frac), true
}

// columnKinds marks columns whose non-empty values are all numeric, and which of those show decimals
// (any value with a fraction, e.g. "1250.00" or a half day "0.5", so nothing is displayed rounded).
func columnKinds(columnCount int, rows [][]string) (numeric []bool, decimal []bool) {
	numeric = make([]bool, columnCount)
	decimal = make([]bool, columnCount)
	seen := make([]bool, columnCount)
	for i := range numeric {
		numeric[i] = true
	}
	for _, row := range rows {
		for ci := 0; ci < columnCount; ci++ {
			if ci >= len(row) || strings.TrimSpace(row[ci]) == "" {
				continue
			}
			seen[ci] = true
			_, dec, ok := parseNumericCell(row[ci])
			if !ok {
				numeric[ci] = false
			} else if dec > 0 {
				decimal[ci] = true
			}
		}
	}
	for i := range numeric {
		if !seen[i] || !numeric[i] {
			numeric[i] = false
			decimal[i] = false
		}
	}
	return numeric, decimal
}

// totalColumns resolves which columns get a footer total, from the TotalColumns meta value.
func totalColumns(columns []string, numeric, decimal []bool, meta map[string]string) []bool {
	out := make([]bool, len(columns))
	spec := ""
	for k, v := range meta {
		if strings.EqualFold(strings.TrimSpace(k), TotalColumnsMetaKey) {
			spec = strings.TrimSpace(v)
		}
	}
	if spec == "" {
		return out
	}
	if spec == "*" {
		copy(out, decimal)
		return out
	}
	wanted := map[string]bool{}
	for _, name := range strings.Split(spec, ",") {
		wanted[strings.ToLower(strings.TrimSpace(name))] = true
	}
	for i, col := range columns {
		out[i] = numeric[i] && wanted[strings.ToLower(strings.TrimSpace(col))]
	}
	return out
}

func anyTrue(values []bool) bool {
	for _, v := range values {
		if v {
			return true
		}
	}
	return false
}

// sumColumns totals the given columns over all rows.
func sumColumns(rows [][]string, which []bool) []float64 {
	sums := make([]float64, len(which))
	for _, row := range rows {
		for ci, on := range which {
			if !on || ci >= len(row) {
				continue
			}
			if n, _, ok := parseNumericCell(row[ci]); ok {
				sums[ci] += n
			}
		}
	}
	return sums
}

func formatAmount(n float64, decimals bool) string {
	s := strconv.FormatFloat(n, 'f', 0, 64)
	if decimals {
		s = strconv.FormatFloat(n, 'f', 2, 64)
	}
	neg := strings.HasPrefix(s, "-")
	s = strings.TrimPrefix(s, "-")
	intPart, frac, hasFrac := strings.Cut(s, ".")
	var b strings.Builder
	for i, r := range intPart {
		if i > 0 && (len(intPart)-i)%3 == 0 {
			b.WriteByte(',')
		}
		b.WriteRune(r)
	}
	out := b.String()
	if hasFrac {
		out += "." + frac
	}
	if neg {
		out = "-" + out
	}
	return out
}

// tableStyles holds the Excel styles for a data table: text and numbers, plain and zebra rows, and the totals row.
type tableStyles struct {
	header, text, textZebra, amount, amountZebra, whole, wholeZebra int
	totalLabel, totalAmount, totalWhole                             int
}

const (
	tableBorderColor = "D1D5DB"
	tableHeaderFill  = "1E3A5F"
	tableZebraFill   = "F3F6FA"
	tableTotalFill   = "E8EEF6"
)

func newTableStyles(f *excelize.File) tableStyles {
	border := []excelize.Border{
		{Type: "left", Color: tableBorderColor, Style: 1},
		{Type: "right", Color: tableBorderColor, Style: 1},
		{Type: "top", Color: tableBorderColor, Style: 1},
		{Type: "bottom", Color: tableBorderColor, Style: 1},
	}
	amountFmt := "#,##0.00"
	wholeFmt := "#,##0"
	mk := func(s excelize.Style) int {
		id, _ := f.NewStyle(&s)
		return id
	}
	zebra := excelize.Fill{Type: "pattern", Color: []string{tableZebraFill}, Pattern: 1}
	total := excelize.Fill{Type: "pattern", Color: []string{tableTotalFill}, Pattern: 1}
	left := &excelize.Alignment{Horizontal: "left", Vertical: "center"}
	right := &excelize.Alignment{Horizontal: "right", Vertical: "center"}
	bold := &excelize.Font{Bold: true, Color: "111827"}
	totalBorder := append([]excelize.Border{}, border...)
	totalBorder[2] = excelize.Border{Type: "top", Color: "1E3A5F", Style: 2}

	return tableStyles{
		header: mk(excelize.Style{
			Font:      &excelize.Font{Bold: true, Color: "FFFFFF", Size: 10},
			Fill:      excelize.Fill{Type: "pattern", Color: []string{tableHeaderFill}, Pattern: 1},
			Alignment: &excelize.Alignment{Horizontal: "center", Vertical: "center", WrapText: true},
			Border:    border,
		}),
		text:        mk(excelize.Style{Border: border, Alignment: left}),
		textZebra:   mk(excelize.Style{Border: border, Alignment: left, Fill: zebra}),
		amount:      mk(excelize.Style{Border: border, Alignment: right, CustomNumFmt: &amountFmt}),
		amountZebra: mk(excelize.Style{Border: border, Alignment: right, CustomNumFmt: &amountFmt, Fill: zebra}),
		whole:       mk(excelize.Style{Border: border, Alignment: right, CustomNumFmt: &wholeFmt}),
		wholeZebra:  mk(excelize.Style{Border: border, Alignment: right, CustomNumFmt: &wholeFmt, Fill: zebra}),
		totalLabel:  mk(excelize.Style{Border: totalBorder, Alignment: left, Font: bold, Fill: total}),
		totalAmount: mk(excelize.Style{Border: totalBorder, Alignment: right, Font: bold, Fill: total, CustomNumFmt: &amountFmt}),
		totalWhole:  mk(excelize.Style{Border: totalBorder, Alignment: right, Font: bold, Fill: total, CustomNumFmt: &wholeFmt}),
	}
}

// writeTableCell writes a value as a typed number when its column is numeric, otherwise as text.
func writeTableCell(f *excelize.File, sheet, cell, value string, numericCol, decimalCol, zebraRow bool, st tableStyles) {
	if numericCol {
		if n, _, ok := parseNumericCell(value); ok {
			_ = f.SetCellValue(sheet, cell, n)
			switch {
			case decimalCol && zebraRow:
				_ = f.SetCellStyle(sheet, cell, cell, st.amountZebra)
			case decimalCol:
				_ = f.SetCellStyle(sheet, cell, cell, st.amount)
			case zebraRow:
				_ = f.SetCellStyle(sheet, cell, cell, st.wholeZebra)
			default:
				_ = f.SetCellStyle(sheet, cell, cell, st.whole)
			}
			return
		}
	}
	_ = f.SetCellValue(sheet, cell, value)
	if zebraRow {
		_ = f.SetCellStyle(sheet, cell, cell, st.textZebra)
	} else {
		_ = f.SetCellStyle(sheet, cell, cell, st.text)
	}
}
