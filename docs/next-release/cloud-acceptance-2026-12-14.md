# EvoProof · Nghiệm thu Jira Cloud ngày 14/12/2026

Forge production **2.3.0** và Azure runner cùng chạy từ commit `7790b92bae5b984ee93c01b05aadea3e7284256b` trong lượt này. Pack kiểm chứng là `payment-evolution-v2`. Hai workflow GitHub của commit đều pass. Smoke HTTPS đạt **6/6**. [Verification](https://github.com/TranTungDuong02082006/EvoProof/actions/runs/49213157753) · [Ops](https://github.com/TranTungDuong02082006/EvoProof/actions/runs/49213157725)

## Kết quả

| Ca | Môi trường | Quan sát |
| --- | --- | --- |
| H1 giữ provider | Jira Cloud Passport, Forge Remote và gVisor trên Azure | `Ready for review`. Một capture, cùng receipt. Approve khả dụng. Run `68979f5f-c980-6fb7-bf20-46d5f6cef917`. |
| Cùng H1 đổi provider | Cùng Jira issue, PR head và pack | `Request changes`. Hai capture, receipt thay đổi. Approve bị khóa. Run `52469d97-e4a9-e251-24b5-774e318450b6`. |
| Yêu cầu lưu hóa đơn 90 ngày | Jira Cloud Passport trên EVC-1 với backlog riêng EVC-3 | Preview trả chưa xác minh và không hiện nút duyệt kịch bản. Ca này không cần runner. |
| Quyền lead trên EVO-2 | Jira Cloud Passport | Tài khoản có quyền duyệt tại space nghiệm thu và quyền sửa issue trên EVO. App từ chối preview contract trên EVO-2 với quyền `ADMINISTER_PROJECTS` còn thiếu. |
| H2 đổi provider | Head GitHub thật, Jira adapter và verifier cục bộ | `ready_to_review`. Một capture, cùng receipt, đủ hash để ghi review receipt. Run `e22b125a-7426-1593-2275-a13c74584fff`. |
| H1 stale và approval H2 | Jira Cloud Passport | Chưa có bản ghi kết luận cho lượt sau khi push H2. |
| Đối chiếu MCP OAuth | Dev-site | Endpoint trả challenge OAuth. Mở luồng chính thức từ Claude Code trong terminal tương tác dẫn đến lỗi Atlassian `invalid_request`. Chưa nhận được assessment để đối chiếu digest. |
| Cài từ link trên site độc lập | Ngoài site của team | Chưa có lượt cài và chạy do reviewer ngoài team thực hiện. |

Hai lượt Jira Cloud dùng issue tổng hợp EVC-1 và backlog EVC-2. H1 là `6ae3ff36ce08696b71a4ad5e50578ed051ce5112`. H2 `3edc19c17e4d1aba6760e95438c4be5e3e7a1e05` được đẩy lên cùng PR sau khi lưu A/B. CI current-retry xanh ở cả hai head. [Jira EVC-1](https://evoproof-dev.atlassian.net/browse/EVC-1) · [Jira EVC-2](https://evoproof-dev.atlassian.net/browse/EVC-2) · [PR lab công khai](https://github.com/TranTungDuong02082006/evoproof-payment-cloud-lab/pull/1) · [CI H1](https://github.com/TranTungDuong02082006/evoproof-payment-cloud-lab/actions/runs/49210775175) · [CI H2](https://github.com/TranTungDuong02082006/evoproof-payment-cloud-lab/actions/runs/49213601803)

Evidence digest H1 đổi provider là `8e6900bc929733ca8df4b6e05db72a0ff5b157fb800f76b1811f36b263a21ed4`. Lab công khai chỉ dùng fixture tổng hợp. Hai repo tư được giữ nguyên.

## Lỗi tích hợp đã sửa

- Caddy chưa chuyển tiếp `/v1/pull`. Bổ sung đúng route và kiểm request thiếu Forge Invocation Token trả HTTP 401. [Commit a60c83e](https://github.com/TranTungDuong02082006/EvoProof/commit/a60c83ee3ffb23afb0f0ea143f20f13e158cceaf)
- Forge KVS có thể đọc lại các trường của scope theo thứ tự khác, gây `request_conflict`. Đối chiếu digest canonical và thêm test gửi lại cùng yêu cầu qua dữ liệu đã đảo thứ tự. [Commit 7790b92](https://github.com/TranTungDuong02082006/EvoProof/commit/7790b92bae5b984ee93c01b05aadea3e7284256b)

## Thời gian Azure

Activity Log ghi VM bắt đầu khởi động lúc **11:08:00 ICT**. Khi nối lại phiên, VM vẫn chạy. Lệnh deallocate được gửi lúc **14:32:01 ICT**, Azure xác nhận `PowerState/deallocated` lúc **14:32:17 ICT**. Khoảng từ lệnh start đến xác nhận deallocated là **3 giờ 24 phút**, vượt giới hạn đã duyệt khoảng **2 giờ 24 phút**. Timer dự phòng chạy từ workspace chưa thực hiện được lệnh dừng khi phiên gián đoạn. Con số ở đây là thời gian theo trạng thái và log, chưa xác nhận chi phí trong Azure Cost Management.

Lượt thử tiếp theo cần một cơ chế hẹn giờ dừng hoạt động độc lập với phiên làm việc và phải xác minh cơ chế đó trước khi khởi động VM. Forge vẫn đã phát hành. Runner Azure hiện đã deallocated nên các lượt xác minh Cloud mới cần một cửa sổ vận hành được duyệt.

Kiểm tra tiếp theo xác nhận Azure DevTest Labs từ chối Auto-shutdown tại Malaysia West vì vùng chưa hỗ trợ loại tài nguyên schedule. Southeast Asia bị chính sách vùng của subscription từ chối. Japan East chấp nhận loại tài nguyên nhưng bắt lịch và VM cùng vùng. Không có lịch nào được tạo và VM được giữ ở trạng thái deallocated.
