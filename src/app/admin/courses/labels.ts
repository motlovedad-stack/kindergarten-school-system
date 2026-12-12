/** Labels for the courses screens. Each is a key of the English dictionary, passed through t(). */

export const WEEKDAY_LABEL: Record<number, string> = { 1: "Thứ 2", 2: "Thứ 3", 3: "Thứ 4", 4: "Thứ 5", 5: "Thứ 6", 6: "Thứ 7", 7: "Chủ nhật" };

export const FEE_PLAN_LABEL: Record<string, string> = { monthly: "Theo tháng", per_course: "Trọn khóa", package: "Theo gói", per_session: "Theo buổi" };

export const SESSION_STATUS_LABEL: Record<string, string> = { scheduled: "Đã lên lịch", held: "Đã dạy", cancelled: "Đã hủy", makeup: "Học bù" };

export const SESSION_STATUS_TONE: Record<string, "slate" | "green" | "red" | "amber"> = { scheduled: "slate", held: "green", cancelled: "red", makeup: "amber" };

export const ENROLLMENT_STATUS_LABEL: Record<string, string> = { active: "Đang học", paused: "Tạm nghỉ", finished: "Đã học xong", dropped: "Đã bỏ học" };
