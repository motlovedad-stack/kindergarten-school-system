import type {
  AdminAudit, Attendance, AttendanceAudit, PayrollSummary, SchoolClass, SchoolSettings,
  Staff, Student, User, StudentAttendance, Invoice,
} from "../domain/types";
import type { ClassSchedule, ClassSession, Course, Enrollment, InvoiceLine } from "../domain/courses";

export interface EntityRepo<T> {
  list(opts?: { fresh?: boolean }): Promise<T[]>;
  findById(id: string): Promise<T | undefined>;
  create(entity: T): Promise<T>;
  /** Merges `patch` into the stored entity and returns the new version. */
  update(id: string, patch: Partial<T>): Promise<T>;
}

export interface AppendLog<T> {
  append(entry: T): Promise<void>;
  list(): Promise<T[]>;
}

export interface UserRepo extends EntityRepo<User> {
  findByAuthUserId(authUserId: string): Promise<User | undefined>;
  findByUsername(username: string): Promise<User | undefined>;
  findByEmail(email: string): Promise<User | undefined>;
  findByStaffId(staffId: string): Promise<User | undefined>;
}

export interface AttendanceRepo extends EntityRepo<Attendance> {
  listByStaff(staffId: string, opts?: { fresh?: boolean }): Promise<Attendance[]>;
  listByDateRange(from: string, to: string): Promise<Attendance[]>;
}

export interface SettingsRepo {
  get(): Promise<SchoolSettings>;
  save(settings: SchoolSettings): Promise<void>;
}

export interface Repositories {
  users: UserRepo;
  staff: EntityRepo<Staff>;
  attendance: AttendanceRepo;
  attendanceAudit: AppendLog<AttendanceAudit>;
  adminAudit: AppendLog<AdminAudit>;
  students: EntityRepo<Student>;
  classes: EntityRepo<SchoolClass>;
  settings: SettingsRepo;
  payroll: EntityRepo<PayrollSummary> & { createMany(rows: PayrollSummary[]): Promise<void> };
  studentAttendance: EntityRepo<StudentAttendance> & { createMany(rows: StudentAttendance[]): Promise<void> };
  invoices: EntityRepo<Invoice> & { createMany(rows: Invoice[]): Promise<void> };
  // Courses and timetable (docs/COURSES.md). Only used when the school has courses switched on.
  courses: EntityRepo<Course>;
  classSchedules: EntityRepo<ClassSchedule>;
  classSessions: EntityRepo<ClassSession> & { createMany(rows: ClassSession[]): Promise<void> };
  enrollments: EntityRepo<Enrollment>;
  invoiceLines: EntityRepo<InvoiceLine> & { createMany(rows: InvoiceLine[]): Promise<void> };
}
