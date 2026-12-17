package reportexport

import (
	"bytes"
	"strconv"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestParseNumericCellKeepsCodesAsText(t *testing.T) {
	cases := map[string]bool{
		"1250.00": true, "-35.5": true, "12,500.75": true, "30": true, "0": true, "0.50": true,
		"00123": false, "PIN0042": false, "1234567890123": false, "": false, "12-05-2026": false, "1,23": false,
	}
	for in, want := range cases {
		if _, _, ok := parseNumericCell(in); ok != want {
			t.Errorf("parseNumericCell(%q) = %v, want %v", in, ok, want)
		}
	}
}

func TestTotalColumnsByNameAndWildcard(t *testing.T) {
	cols := []string{"Code", "Days", "Gross", "Net"}
	rows := [][]string{{"PIN1", "30", "1000.00", "900.50"}, {"PIN2", "28", "2000.00", "1800.25"}}
	numeric, decimal := columnKinds(len(cols), rows)
	if numeric[0] || !numeric[1] || decimal[1] || !decimal[2] {
		t.Fatalf("unexpected kinds numeric=%v decimal=%v", numeric, decimal)
	}
	byName := totalColumns(cols, numeric, decimal, map[string]string{"TotalColumns": "gross, Days, Code"})
	if byName[0] || !byName[1] || !byName[2] || byName[3] {
		t.Fatalf("by name = %v", byName)
	}
	wild := totalColumns(cols, numeric, decimal, map[string]string{"TotalColumns": "*"})
	if wild[1] || !wild[2] || !wild[3] {
		t.Fatalf("wildcard = %v", wild)
	}
	sums := sumColumns(rows, wild)
	if sums[2] != 3000 || sums[3] != 2700.75 {
		t.Fatalf("sums = %v", sums)
	}
	if got := formatAmount(1234567.5, true); got != "1,234,567.50" {
		t.Fatalf("formatAmount = %s", got)
	}
}

func TestBuildXLSXWritesNumbersAndTotalsRow(t *testing.T) {
	cols := []string{"Code", "Name", "Days", "Net"}
	rows := [][]string{{"00123", "A", "30", "1000.00"}, {"00124", "B", "28", "2,500.50"}}
	data, err := BuildXLSX(ReportLetterhead{ReportTitle: "Salary Sheet"}, cols, rows, map[string]string{"TotalColumns": "Net"})
	if err != nil {
		t.Fatal(err)
	}
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	sheet := f.GetSheetName(0)
	all, _ := f.GetRows(sheet)
	header := -1
	for i, r := range all {
		if len(r) > 0 && r[0] == "Code" {
			header = i + 1
		}
	}
	if header < 0 {
		t.Fatal("header row not found")
	}
	cell := func(col string, row int) string { return col + strconv.Itoa(row) }
	if typ, _ := f.GetCellType(sheet, cell("A", header+1)); typ == excelize.CellTypeNumber {
		t.Error("employee code with leading zero must stay text")
	}
	if v, _ := f.GetCellValue(sheet, cell("A", header+1)); v != "00123" {
		t.Errorf("code = %q", v)
	}
	raw, _ := f.GetCellValue(sheet, cell("D", header+2), excelize.Options{RawCellValue: true})
	if raw != "2500.5" {
		t.Errorf("net raw value = %q, want number 2500.5", raw)
	}
	label, _ := f.GetCellValue(sheet, cell("A", header+3))
	total, _ := f.GetCellValue(sheet, cell("D", header+3), excelize.Options{RawCellValue: true})
	if label != "Total (2)" || total != "3500.5" {
		t.Errorf("totals row = %q / %q", label, total)
	}
}

func TestBuildPDFWithTotals(t *testing.T) {
	cols := []string{"Code", "Name", "Net"}
	rows := [][]string{{"PIN1", "A long employee name", "1000.00"}, {"PIN2", "B", "2000.00"}}
	data, err := BuildPDF(ReportLetterhead{ReportTitle: "Salary Sheet"}, cols, rows, map[string]string{"TotalColumns": "*"})
	if err != nil || len(data) < 500 || !bytes.HasPrefix(data, []byte("%PDF")) {
		t.Fatalf("pdf err=%v len=%d", err, len(data))
	}
	w := pdfColumnWidths(cols, rows, 270)
	if !(w[1] > w[0] && w[1] > w[2]) || w[0]+w[1]+w[2] < 269.9 {
		t.Fatalf("widths = %v", w)
	}
}

func TestHalfDayMakesColumnDecimal(t *testing.T) {
	numeric, decimal := columnKinds(1, [][]string{{"2"}, {"0.5"}})
	if !numeric[0] || !decimal[0] {
		t.Fatalf("numeric=%v decimal=%v", numeric, decimal)
	}
}
