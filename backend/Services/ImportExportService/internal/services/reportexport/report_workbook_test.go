package reportexport

import (
	"bytes"
	"fmt"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestBuildXLSXWorkbook_fourSheets(t *testing.T) {
	letterhead := ReportLetterhead{
		CompanyName:    "Acme Ltd",
		CompanyAddress: "Dhaka",
		ReportTitle:    "Daily Attendance Report — 2026-05-13",
	}
	columns := []string{"SL", "Employee ID", "Name", "Designation", "Shift", "In", "Out", "Status", "OT Hours"}
	sheets := []WorkbookSheet{
		{
			Name: "Department", Title: "Daily Attendance Report — By Department", HeaderColor: "D9EAF7",
			Columns: columns,
			Groups: []WorkbookGroup{{Label: "Department: Admin", Rows: [][]string{{"1", "E1", "Alice", "Mgr", "G", "08:00", "17:00", "Present", "0"}}}},
		},
		{
			Name: "Section", Title: "Daily Attendance Report — By Section", HeaderColor: "D1FAE5",
			Columns: columns,
			Groups: []WorkbookGroup{{Label: "Section: IT", Rows: [][]string{{"1", "E1", "Alice", "Mgr", "G", "08:00", "17:00", "Present", "0"}}}},
		},
		{
			Name: "Designation", Title: "Daily Attendance Report — By Designation", HeaderColor: "FDE68A",
			Columns: columns,
			Groups: []WorkbookGroup{{Label: "Designation: Manager", Rows: [][]string{{"1", "E1", "Alice", "Mgr", "G", "08:00", "17:00", "Present", "0"}}}},
		},
		{
			Name: "Line", Title: "Daily Attendance Report — By Line", HeaderColor: "E9D5FF",
			Columns: columns,
			Groups: []WorkbookGroup{{Label: "Line: Line 1", Rows: [][]string{{"1", "E1", "Alice", "Mgr", "G", "08:00", "17:00", "Present", "0"}}}},
		},
	}

	data, err := BuildXLSXWorkbook(letterhead, sheets, nil)
	if err != nil {
		t.Fatal(err)
	}
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	names := f.GetSheetList()
	if len(names) != 4 {
		t.Fatalf("sheet count = %d, want 4: %v", len(names), names)
	}
	// Letterhead rows 1-3, a spacer row, then the column header.
	header, _ := f.GetCellValue("Department", "A5")
	if header != "SL" {
		t.Fatalf("Department A5 = %q, want SL", header)
	}
	group, _ := f.GetCellValue("Department", "A6")
	if group != "Department: Admin" {
		t.Fatalf("Department A6 = %q", group)
	}
}

func TestBuildXLSXWorkbook_portraitSummaryAndTotals(t *testing.T) {
	columns := []string{"SL", "ID", "Name", "Designation", "Shift", "In", "Out", "Status", "OT"}
	sheets := []WorkbookSheet{{
		Name: "Department", Title: "Daily — By Department", HeaderColor: "DBEAFE", Columns: columns,
		Groups: []WorkbookGroup{{Label: "Department: Admin  (2 employees)", Rows: [][]string{
			{"1", "E1", "Alice", "Mgr", "G", "08:00", "17:00", "Present", "1.5"},
			{"2", "E2", "Bob", "Clerk", "G", "", "", "Absent", ""},
		}}},
	}}
	meta := map[string]string{"Orientation": "Portrait", "TotalColumns": "OT", "Summary": "Total 2  •  Present 1  •  Absent 1"}

	data, err := BuildXLSXWorkbook(ReportLetterhead{CompanyName: "Acme", CompanyAddress: "Dhaka", ReportTitle: "Daily"}, sheets, meta)
	if err != nil {
		t.Fatal(err)
	}
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	layout, err := f.GetPageLayout("Department")
	if err != nil {
		t.Fatal(err)
	}
	if layout.Orientation == nil || *layout.Orientation != "portrait" {
		t.Fatalf("orientation = %v, want portrait", layout.Orientation)
	}
	if layout.Size == nil || *layout.Size != excelPaperA4 {
		t.Fatalf("paper size = %v, want A4", layout.Size)
	}
	if layout.FitToWidth == nil || *layout.FitToWidth != 1 {
		t.Fatalf("fit to width = %v, want 1", layout.FitToWidth)
	}

	summary, _ := f.GetCellValue("Department", "A4")
	if summary != meta["Summary"] {
		t.Fatalf("summary row = %q", summary)
	}
	header, _ := f.GetCellValue("Department", "A6")
	if header != "SL" {
		t.Fatalf("header A6 = %q, want SL", header)
	}
	totalLabel, _ := f.GetCellValue("Department", "A10")
	if totalLabel != "Total employees: 2" {
		t.Fatalf("total label A10 = %q", totalLabel)
	}
	otTotal, _ := f.GetCellValue("Department", "I10")
	if otTotal != "1.50" {
		t.Fatalf("OT total I10 = %q, want 1.50", otTotal)
	}
	// Status cells are colored by tone.
	presentStyle, _ := f.GetCellStyle("Department", "H8")
	absentStyle, _ := f.GetCellStyle("Department", "H9")
	if presentStyle == absentStyle {
		t.Fatal("present and absent statuses share a style; want distinct colors")
	}
}

func TestBuildGroupedPDF_portraitPagesAndBands(t *testing.T) {
	rows := make([][]string, 0, 120)
	for i := 1; i <= 120; i++ {
		rows = append(rows, []string{fmt.Sprint(i), fmt.Sprintf("E%03d", i), "Worker Name", "Operator", "G", "08:00", "17:00", "Present", "2"})
	}
	spec := WorkbookSheet{
		Name: "Department", Title: "Daily Attendance Report — 2026-12-18", HeaderColor: "DBEAFE",
		Columns: []string{"SL", "ID", "Name", "Designation", "Shift", "In", "Out", "Status", "OT"},
		Groups:  []WorkbookGroup{{Label: "Department: Sewing  (120 employees)", Rows: rows}},
	}
	data, err := BuildGroupedPDF(ReportLetterhead{CompanyName: "Acme"}, spec, map[string]string{"Orientation": "Portrait", "TotalColumns": "OT", "Summary": "Total 120  •  Present 120"})
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(data, []byte("%PDF")) {
		t.Fatal("output is not a PDF")
	}
	// Portrait A4 media box is 595.28 x 841.89 points.
	if !bytes.Contains(data, []byte("/MediaBox [0 0 595.28 841.89]")) {
		t.Fatal("PDF pages are not A4 portrait")
	}
	if pages := bytes.Count(data, []byte("/Type /Page\n")); pages < 2 {
		t.Fatalf("pages = %d, want the 120 rows to span at least 2 pages", pages)
	}
}

func TestIsPortrait(t *testing.T) {
	cases := []struct {
		meta map[string]string
		cols int
		want bool
	}{
		{nil, 9, false},
		{nil, 6, true},
		{map[string]string{"Orientation": "Portrait"}, 9, true},
		{map[string]string{"orientation": "landscape"}, 4, false},
	}
	for _, c := range cases {
		if got := isPortrait(c.meta, c.cols); got != c.want {
			t.Errorf("isPortrait(%v, %d) = %v, want %v", c.meta, c.cols, got, c.want)
		}
	}
}

func TestStatusTone(t *testing.T) {
	cases := map[string]string{
		"Present": "good", "Manual Present": "good", "Weekly Off Present": "good",
		"Absent": "bad", "Leave Without Pay": "bad",
		"Late": "warning", "Missing Punch": "warning", "Half Day": "warning",
		"Leave": "leave", "Weekly Off": "off", "Holiday": "off",
	}
	for in, want := range cases {
		if got := statusTone(in); got != want {
			t.Errorf("statusTone(%q) = %q, want %q", in, got, want)
		}
	}
}
