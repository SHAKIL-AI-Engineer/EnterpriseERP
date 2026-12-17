import api from '@/lib/api';
import { unwrapApiData } from '@/lib/api-response';

export interface DashboardSummary {
  totalWorkforce: number;
  presentToday: number;
  onLeaveToday: number;
  openPositions: number;
  workforceGrowth: number;
  attendanceTrend: number;
}

export interface AttendanceStat {
  date: string;
  presentCount: number;
  targetCount: number;
}

export interface DepartmentStat {
  departmentName: string;
  employeeCount: number;
  color: string;
}

export interface RecentHire {
  name: string;
  position: string;
  department: string;
  joinDate: string;
  imageUrl: string;
}

export interface UpcomingEvent {
  name: string;
  eventType: string;
  date: string;
  color: string;
}

export const getDashboardSummary = async () => {
  const response = await api.get<unknown>('/dashboard/summary');
  return unwrapApiData<DashboardSummary>(response.data);
};

export const getAttendanceStats = async () => {
  const response = await api.get<unknown>('/dashboard/attendance-stats');
  return unwrapApiData<AttendanceStat[]>(response.data);
};

export const getDepartmentStats = async () => {
  const response = await api.get<unknown>('/dashboard/department-stats');
  return unwrapApiData<DepartmentStat[]>(response.data);
};

export const getRecentHires = async () => {
  const response = await api.get<unknown>('/dashboard/recent-hires');
  return unwrapApiData<RecentHire[]>(response.data);
};

export const getUpcomingEvents = async () => {
  const response = await api.get<unknown>('/dashboard/upcoming-events');
  return unwrapApiData<UpcomingEvent[]>(response.data);
};

// ---- Management dashboard (active employees only) ----

export interface NameCount { name: string; count: number }
export interface MonthCount { year: number; month: number; count: number }

export interface WorkforceDashboard {
  activeEmployees: number;
  male: number;
  female: number;
  otherGender: number;
  joinedThisMonth: number;
  joinedLastMonth: number;
  separationsThisMonth: number;
  pendingSeparations: number;
  openPositions: number;
  otEnabled: number;
  averageTenureYears: number;
  averageAge: number;
  departments: NameCount[];
  designations: NameCount[];
  employmentTypes: NameCount[];
  tenure: NameCount[];
  ageBands: NameCount[];
  joiners: MonthCount[];
  recentHires: { id: string; employeeId: string; name: string; department: string; designation: string; joinDate: string }[];
  upcomingEvents: { id: string; employeeId: string; name: string; department: string; type: string; date: string; years: number }[];
}

export interface AttendanceDay {
  date: string;
  records: number;
  present: number;
  late: number;
  absent: number;
  leave: number;
  missingPunch: number;
  off: number;
  overtimeMinutes: number;
}

export interface PayrollMonth {
  yearNo: number;
  monthNo: number;
  employees: number;
  grossSalary: number;
  totalEarnings: number;
  overtimeHours: number;
  overtimeAmount: number;
  totalDeduction: number;
  netSalary: number;
  approvedEmployees: number;
  paidEmployees: number;
}

export const getWorkforceDashboard = async (companyId: string) => {
  const response = await api.get<unknown>('/dashboard/workforce', { params: { companyId } });
  return unwrapApiData<WorkforceDashboard>(response.data);
};

export const getAttendanceDashboard = async (companyId: string, fromDate: string, toDate: string) => {
  const response = await api.get<unknown>('/attendance/dashboard', { params: { companyId, fromDate, toDate } });
  return unwrapApiData<AttendanceDay[]>(response.data);
};

export const getPayrollDashboard = async (companyId: string, toYear: number, toMonth: number, months = 12) => {
  const response = await api.get<unknown>('/payroll/dashboard', { params: { companyId, toYear, toMonth, months } });
  return unwrapApiData<PayrollMonth[]>(response.data);
};
