import Link from "next/link";
import { Card } from "@/components/ui";

export const metadata = { title: "Quyền riêng tư & vị trí" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Card className="space-y-4 p-6 text-sm leading-relaxed text-slate-700">
        <h1 className="text-xl font-bold text-slate-900">Chính sách quyền riêng tư &amp; vị trí</h1>
        <section>
          <h2 className="font-semibold text-slate-900">Dữ liệu vị trí chúng tôi thu thập</h2>
          <p>
            Chỉ khi bạn bấm <strong>Chấm công vào</strong> hoặc <strong>Chấm công ra</strong>, điện thoại sẽ được hỏi vị trí một
            lần. Chúng tôi lưu vĩ độ, kinh độ, sai số do điện thoại báo (mét), khoảng cách tới trường và thời gian do máy chủ ghi nhận.
          </p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Những điều chúng tôi không làm</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Không bao giờ theo dõi vị trí liên tục hoặc chạy nền.</li>
            <li>Không thu thập vị trí khi bạn chỉ mở hoặc sử dụng ứng dụng.</li>
            <li>Không chia sẻ vị trí của bạn với bất kỳ ai ngoài ban quản lý trường.</li>
          </ul>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Vì sao cần vị trí</h2>
          <p>
            Giờ công giúp trường xác nhận thời gian làm việc được ghi nhận tại trường. Vị trí ngoài phạm vi hoặc kém chính xác
            <strong> không</strong> bị từ chối tự động mà được đánh dấu để quản trị viên xem xét, vì GPS điện thoại không phải lúc nào
            cũng chính xác.
          </p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Nếu bạn không cho phép vị trí</h2>
          <p>Bạn vẫn chấm công được. Bản ghi sẽ được đánh dấu &quot;Không có vị trí&quot; và quản trị viên sẽ duyệt.</p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Ai được xem và lưu bao lâu</h2>
          <p>
            Chỉ hiệu trưởng và quản trị viên xem được vị trí chấm công. Dữ liệu được lưu cùng hồ sơ lương và nhân sự. Mọi thay đổi
            của quản trị viên đều được ghi lại: ai sửa, lúc nào và lý do. Liên hệ văn phòng trường để hỏi hoặc điều chỉnh dữ liệu.
          </p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Thông tin của trẻ</h2>
          <p>
            Hồ sơ học sinh, phụ huynh và học phí chỉ hiệu trưởng và quản trị viên xem được. Giáo viên chỉ thấy tên học sinh lớp mình
            để điểm danh. Thông tin này không bao giờ được công khai.
          </p>
        </section>
        <p><Link href="/" className="font-medium text-brand-700 hover:underline">Quay lại ứng dụng</Link></p>
      </Card>
    </main>
  );
}
