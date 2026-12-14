# EvoProof · Hướng phát triển sản phẩm

**Ngày chốt** 14/12/2026 · **Baseline** `7e8a39d` · **Trạng thái** Sẵn sàng bắt đầu với các giả định về quyền repo và môi trường phát hành cần kiểm tra ở G0.

Xem [review bản hiện tại](baseline-review.md), [kế hoạch triển khai](implementation-plan.md) và [bằng chứng PR thật](pr-proof.md).

## Quyết định sản phẩm

Một bản vá có thể sửa đúng lỗi hôm nay và vẫn làm hỏng hành vi mà đội đã cam kết cho phiên bản tiếp theo. EvoProof giúp reviewer xác định trường hợp đó bằng một điều kiện backlog trong Jira đã được lead xác nhận, một phép thử độc lập trên đúng head của PR, và bằng chứng đủ cụ thể để developer sửa theo cách họ chọn.

Phiên bản Codegeist tập trung vào một repo GitHub công khai do team cho phép và một họ tình huống thanh toán có thể biến đổi theo Jira. Một PR thật từng xanh phải cho hai kết quả khác nhau trên cùng head khi chỉ đổi điều kiện đã duyệt trong Jira. Sau khi sửa chính PR đó, kiểm lại điều kiện từng fail để chứng minh lần sửa có tác dụng. Giám khảo có thể tự đổi điều kiện hoặc chạy một biến thể đã đăng ký và xem bằng chứng trên site của họ.

## Người dùng và hành trình

| Vai trò | Quyết định hoặc việc thực hiện |
| --- | --- |
| Lead dự án | Liên kết PR và work item backlog. Xem trích đoạn nguồn, sự kiện và các assertion chuẩn hóa. Sửa Jira hoặc duyệt hợp đồng theo quyền dự án. Chọn rõ điều kiện bắt buộc hay tham khảo. |
| Developer/coding agent | Đọc hành vi mong đợi và phản ví dụ. Sửa theo kiến trúc repo, push commit vào PR và yêu cầu kiểm lại. Agent có thể đề xuất kịch bản tương lai để lead duyệt ở giai đoạn mở rộng. |
| Reviewer | Mở Passport từ Jira. Thấy hành động phù hợp, lý do, SHA và phép đo ảnh hưởng tới quyết định ngay ở màn đầu. Ghi nhận quyết định với tư cách cá nhân, có lịch sử đối chiếu. |
| Admin | Cài Forge qua link, cấp quyền Jira/Rovo, chọn repo đã được phép và kiểm tra trạng thái runner. Có thể dùng Passport hoàn toàn qua UI khi external MCP bị tắt. |

**Ví dụ thông báo.** “Yêu cầu sửa trước khi merge. CI hiện tại xanh. Khi mất phản hồi sau capture rồi đổi provider trước lần retry, bản `H1` capture hai lần. Yêu cầu `EVO-3` quy định một lần và giữ nguyên receipt.” Hiện ledger rút gọn, link nguồn nếu có quyền, và nút **Verify latest commit**. Nếu runner lỗi, UI ghi **Not verified** kèm lỗi có thể xử lý và hướng chạy lại.

## Phạm vi phát hành

| Bắt buộc để nộp | Tiếp theo khi bằng chứng đạt |
| --- | --- |
| Forge Jira Passport, một luồng PR GitHub thật, phiên bản Jira được duyệt quyết định probe, bằng chứng khách quan và lưu quyết định, MCP parity trên site hỗ trợ, cài độc lập và vận hành trong kỳ chấm. | Thêm domain do người khác viết oracle, private repos theo GitHub App, xuất báo cáo/extension đáng tin cậy, failover PostgreSQL, đề xuất kịch bản hoặc candidate bằng model có human approval. |
| Bộ regression tham chiếu và mã lỗi giữ được cho dữ liệu cũ. Một PR mẫu với H1 và H2, cùng biến thể riêng cho người đánh giá. | Hỗ trợ Bitbucket/monorepo, nhiều runtime và check pack, khôi phục lịch sử và quản trị dữ liệu theo tổ chức. |

Release này dùng runner và check pack xác định, UI sinh câu chữ từ evidence có cấu trúc, và external MCP dùng phiên OAuth của developer. Sau release, team có thể cho phép model dùng credential riêng để đề xuất điều kiện từ Jira/Confluence hoặc tóm tắt evidence. Câu tóm tắt phải gắn tới ID của bằng chứng. Quyền approve, validate evidence, xác định verdict và chạy mã hỗ trợ vẫn do các thành phần xác định và người có quyền kiểm soát. Lead xác nhận thay đổi nguồn trước khi báo cáo nào dùng phiên bản mới. EvoProof lưu provenance và lịch sử của contract, còn Jira giữ vai trò nguồn yêu cầu.

## Yêu cầu nghiệm thu

| Mã | Yêu cầu | Cách chấp nhận |
| --- | --- | --- |
| FR-01 | Lead duyệt nguồn Jira và kịch bản thực thi. | Cùng head H1, A giữ provider và B đổi provider cho kết quả khác nhau theo oracle. Ca C là yêu cầu ngoài hỗ trợ, app nêu lý do và tạo bằng chứng ở trạng thái Not verified hoặc từ chối xếp job. Sửa điều kiện nguồn đã duyệt làm bản cũ stale. |
| FR-02 | Bind và kiểm PR thật. | Run lưu ID repo, PR number, base và head do server đọc. Bytes được tải và xác thực tại đúng revision. Sau push H2, H1 không được dùng để phê duyệt hiện tại. H2 qua cùng scenario B, ref evidence trỏ đúng H2. |
| FR-03 | Reviewer thấy ngay tác động tới quyết định. | Một trong bốn trạng thái `ready_to_review`, `request_changes`, `not_verified`, `stale`, kèm lý do và hành động tiếp. Condition tham khảo chỉ hiện cảnh báo. Ghi quyết định cần quyền Jira và đúng run hiện hành. |
| FR-04 | Developer và external agent sửa với cùng evidence. | MCP lấy contract và PR hiện hành, gửi request có idempotency và đọc cùng run/attempt/evidence như Jira. Response cho biết input, kỳ vọng, giá trị quan sát, phạm vi, lệnh chạy lại an toàn và link. MCP thiếu tool approve. |
| DATA-01 | Có thể kiểm toán đúng kết quả và tái lập. | Lưu bất biến scope, source và scenario digest, required checks, input, runner/image/pack digest, evidence digest và thời điểm. Terminal chỉ nhận từ attempt khớp và bộ checks đầy đủ, từng check có duy nhất ID và provenance riêng. |
| DATA-02 | Giữ lịch sử và quyền truy cập trong vòng đời. | Review receipt append-only. Lịch sử cũ gắn scope cũ. Recheck quyền Jira hiện hành đối với cả issue và backlog. Xử lý legacy theo bộ đọc v1 riêng và hiện nhãn catalog. |
| INT-01 | Jira và GitHub liên kết có thể đối chiếu. | Passport link đúng PR và SHA. GitHub có Check Run của head hoặc liên kết PR đã xác minh theo phương án release dự phòng. Giám khảo từ site mới dùng được repo thử công khai với quyền tối thiểu. |
| NFR-01 | Điều phối và verdict an toàn khi thất bại. | Denied, timeout, result sai scope, check thiếu/trùng, mã không hỗ trợ, lỗi source API và attempt muộn không mở approve. Yêu cầu đồng thời/retry không đẻ job trùng. Những thông tin chưa được phép đọc chỉ trả mã lỗi tổng quát. |
| NFR-02 | Reviewer biết hệ thống còn đang làm gì. | Hiện receipt ngay khi queue nhận. Mục tiêu phát hành p95 từ submit đến terminal ≤ 90 giây sau warm-up trên 20 lượt đầu vào được hỗ trợ, toàn bộ lượt hợp lệ có đủ evidence trong điều kiện bình thường, deadline cứng 150 giây. Đo fault injection riêng, công bố cả số lượt lỗi, p50/p95 warm/cold và tỉ lệ Not verified. |
| OPS-01 | Bản có thể cài và thử trong kỳ chấm. | Admin ngoài team cài bản production qua link trên site riêng, reviewer thường chạy luồng PR và tài khoản thiếu quyền bị chặn tại app. Nếu quảng bá MCP, external OAuth phải chạy trên site đã bật và có trace khớp UI. |

## Kiến trúc và quy tắc vận hành

```mermaid
flowchart LR
  Jira["Jira issue và backlog"] --> Forge["Forge · Quyền, contract và review"]
  Passport["Jira Passport"] <--> Forge
  Agent["Coding agent qua Atlassian MCP"] <--> Forge
  Forge --> Queue["Forge Queue"]
  Queue --> Remote["Remote · Bind PR, xếp job, kiểm integrity"]
  GitHub["GitHub · PR metadata và source cố định tại SHA"] <--> Remote
  Remote --> Runner["Runner · Check pack đã pin, không egress"]
  Runner --> Remote
  Remote --> Queue
  Queue --> Forge
  Forge --> History["Forge KVS · Contract, Passport, quyết định"]
```

**1. Jira → điều kiện.** V1 đọc một block acceptance chuẩn từ Jira ADF với parser giới hạn. Dự kiến các khóa `Scenario`, `Provider at retry`, `Max captures`, `Same receipt`, `Fresh payment provider`. Họ kịch bản `capture-ack-lost` cho phép `keep` hoặc `switch`, đặt limit một capture, giữ receipt và đối chiếu provider của giao dịch mới theo chính sách. Trường Mode mặc định là required và lead có thể duyệt advisory. Luồng approve cho lead xem trích đoạn do parser rút từ nguồn, các trường canonical, nguồn issue ID và đường dẫn, lý do parse lỗi và tính bắt buộc. Thiếu, lặp hoặc mâu thuẫn trường được đưa về trạng thái cần bổ sung. Phiên bản mang digest của dữ liệu nguồn semantic đã duyệt, digest của scenario, pack và policy, cùng người duyệt, thời điểm. Không lưu toàn bộ ADF nếu trích đoạn đủ để kiểm. Khi refresh/ghi quyết định, kiểm lại quyền và digest trường nguồn. Kịch bản mới ngoài schema đi qua extension của check pack sau khi có oracle.

**2. PR → bytes đã ràng buộc.** V1 nhận URL GitHub hoặc owner/repo/PR number khi setup. Server kiểm allowlist repository ID theo từng installation và quyền cài đặt, chỉ nhận PR mở cùng repo, trong đường dẫn hỗ trợ. Dùng GitHub Pulls API đọc base, head và repository ID, tải chỉ file cho phép tại đúng SHA và xác minh Git object ID với bytes trước khi chạy. Hạn chế dung lượng, số file, đường dẫn đặc biệt và source kiểu symlink/submodule. Request từ UI hoặc MCP dùng binding trên Jira và `expected_head_sha` như điều kiện lạc quan. Hash fixture 64 ký tự v1 là định danh nội dung khác với commit SHA GitHub 40 ký tự, cần `source_kind` phân biệt. Mọi lần ghi quyết định kiểm lại head và contract ngay trước ghi, trả timestamp quan sát. Review receipt chỉ gắn head được quan sát, luôn đọc lại head khi dùng receipt làm trạng thái hiện hành. Không bật cơ chế auto-merge. [GitHub Pulls API](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request)

**3. Scope → thực thi.** Envelope V2 giữ `installation_id, issue_id, contract_version, source_digest, scenario_digest, repository_id, pr_number, base_sha, head_sha, snapshot_digest, pack_digest, image_digest, run_id, attempt_id, deadline_ms, required_checks`. Nơi phân phối job chỉ truyền tham số DSL, phiên bản pack và SHA đã xác nhận. Check pack do EvoProof quản lý thực thi baseline trên candidate, gây mất phản hồi giả lập sau capture và so sánh ledger/receipt sau retry. Candidate code chỉ chạy trong sandbox không token/network/volume ghi hệ thống, có hạn chế thời gian, tiến trình, bộ nhớ và stdout. V1 giới hạn project không phụ thuộc ngoài check pack đã chuẩn bị, không chạy workflow cài đặt của repo. Trusted harness giữ assertion và oracle riêng khỏi candidate. Ledger dùng dữ liệu tổng hợp với thông số biến thiên độc lập với implementation.

**4. Kết quả → verdict.** Remote và Forge đối chiếu lần lượt identity, kết quả runner, pack/image/snapshot/scenario, đúng danh sách ID và vai trò của check bắt buộc, và kích thước. Không hợp lệ trả `not_verified` kèm mã lỗi. Với scope còn hiệu lực, counterexample đáng tin của một yêu cầu bắt buộc sinh `request_changes`. Nếu đồng thời có check thiếu, giữ cảnh báo rằng các check đó chưa được xác minh. Không có failure đã xác minh và còn thiếu check thì `not_verified`. Mọi check bắt buộc pass mới trả `ready_to_review`. Nếu head/source đã đổi, `stale` thắng các trạng thái khác khi hiển thị hiện hành. Passport và review receipt giữ evidence digest, head, scenario và actor. UI dùng verdict server trả về cho quyền approve. Tool MCP trả đầy đủ scope tương ứng, summary kết xuất từ cùng evidence.

**5. Lưu trữ và tích hợp.** V1 dùng Forge KVS cho contract, bằng chứng đã chấp nhận và review receipts, Remote lưu durable trên đĩa với một worker process và hàng đợi có giới hạn. Dùng schema và test bất biến của workspace database để định hình envelope và tích hợp qua một đường chạy, tránh hai bộ quy tắc verdict triển khai song song. Sau khi quan sát lưu lượng và phục hồi thực tế, triển khai PG lease/tenant fencing để hỗ trợ nhiều worker. GitHub Checks tích hợp qua GitHub App có quyền Checks write trên repo team, dùng `head_sha` và idempotency theo run/scope. Trên PR chỉ công khai kết quả đã rút gọn được cho phép; chi tiết Jira chỉ ở Passport được phân quyền. Phép đối chứng A/B chỉ dùng chế độ evidence riêng, một hợp đồng chính điều khiển check công khai trên mỗi PR. [GitHub Checks API](https://docs.github.com/en/rest/checks/runs#create-a-check-run)

## Thành công và cách đo

| Câu hỏi | Thiết kế, metric và ngưỡng đưa ra trước khi chạy |
| --- | --- |
| Jira thực sự điều khiển thuật toán không? | Same-head A/B/C và H1→H2 thuộc G1–G2. Tất cả 4 kết quả phải khớp oracle. Lặp mỗi ca hợp lệ ít nhất 3 lần, giống verdict và expected/observed sau khi bỏ timestamp. Source thay đổi ngoài trường semantic phải có test kiểm tính ổn định. |
| Có làm sai quyết định review không? | Tập 8 ca pilot giữ kín trước khi sửa thuật toán, tách repo/scenario lineage và test sinh từ cùng template khi có thể. Bao phủ safe, unsafe, stale, scope mismatch, timeout. Không có false approval trong số ca unsafe/stale được quan sát. Báo mẫu số và khoảng tin cậy kèm kết quả. Đây là ngưỡng pilot, không suy ngoại chất lượng tổng thể. |
| Có lợi hơn CI biết cùng probe không? | 4–6 reviewer ngoài nhóm triển khai, tối thiểu 4 ca/người, phân bổ thứ tự/ngữ cảnh qua các ca tương đương để tránh nhớ đáp án. Hai giao diện đều có Jira, PR và cùng kết quả probe. Đo đúng/sai, thời gian từ mở tới quyết định đúng, số chuyển màn hình, số lần cần trợ giúp và lỗi thao tác. Mục tiêu median thời gian cho quyết định đúng giảm ≥25%, tổng tỉ lệ quyết định đúng không thấp hơn đối chứng. Báo cả timeout/không trả lời theo quy tắc định trước. |
| Có giảm công lấy đúng điều kiện backlog không? | Bổ sung so sánh phụ với CI hiện tại và CI được cấp Jira + probe. Log từ nguồn tới runnable condition, số lần phải gõ lại dữ liệu, thời gian setup và run. Tính tổng thời gian reviewer + setup khi đủ dữ liệu. Không dùng CI thiếu probe để kết luận thắng CI cùng thông tin. |
| Có cải thiện coding agent không? | Sau release, dùng ít nhất 12 task ghép cặp ở ≥2 repo ngoài lab, khóa oracle và bộ ca trước khi chạy; hai điều kiện cùng model, budget, thời gian, tools và thứ tự phân bổ. Ghi pass@1/held-out, false approve, token/runtime, timeout theo task và khoảng tin cậy cho chênh lệch ghép cặp. WEAVE là dữ liệu tham khảo để chọn ca, không làm tiêu chí dừng. |

Tất cả ca giữ kín dùng oracle có tác giả hoặc người nghiệm thu khác người viết checker, cùng manifest phiên bản. Gắn label dữ liệu thật, fixture, synthetic và pilot riêng khi công bố. Khoảng tin cậy của pilot báo theo đơn vị reviewer hoặc task phù hợp đơn vị phân bổ. Pilot nhỏ có thể chứng minh một tác động sử dụng quan sát được. Chỉ so sánh SOTA khi có đối thủ chạy trên cùng task, quyền, budget và oracle; baseline fixture hiện tại đã hòa CI được cấp cùng probe.

## Nghiệm thu theo thể lệ Codegeist

| Tiêu chí | Minh chứng chốt |
| --- | --- |
| Vòng đủ điều kiện | Forge Jira chạy trên site độc lập; cài bằng link production, làm được các thao tác đã công bố. Kiểm category Apps for Software Teams và submission packet theo thể lệ. |
| Triển khai kỹ thuật | Bao phủ same-head A/B/C, H1→H2, stale và evidence bị thiếu, quyền reviewer và MCP parity. Giữ trace có thể đối chiếu giữa Jira, PR và runner. |
| Thiết kế | Reviewer hiểu hành động tiếp theo từ màn đầu, mở đúng nguồn/chứng cứ, dùng được bàn phím và đọc được trạng thái không phụ thuộc màu. |
| Tác động | Pilot có baseline tương đương, ghi thời gian, lỗi quyết định và giới hạn. |
| Đổi mới | Yêu cầu tương lai do lead duyệt thay đổi đầu vào thực thi kiểm chứng trên chính commit hiện hành. |
| Trình bày | Hướng dẫn cài và tự chạy tiếng Anh, liên kết submission/video hợp lệ theo luật và kết quả trước/sau tái lập được. |

Mốc nộp **03:00 ngày 23/12/2026, giờ Việt Nam**. Kỳ chấm theo luật kết thúc **08:00 ngày 04/02/2027, giờ Việt Nam**. Chốt người vận hành và chi phí trước khi kích hoạt hạ tầng. [Thể lệ Codegeist 2026](https://codegeist2026.devpost.com/rules) · [Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/)

## Giả định đang theo dõi

- Team kiểm soát repo TypeScript/JavaScript thử nghiệm và có thể cấp quyền tích hợp GitHub cho repo đó. Repo mẫu dùng dữ liệu tổng hợp. Dương xác nhận ở G0.
- Mingpham xác nhận Sharing, môi trường judge và ngân sách trong G0. Giữ App ID hiện tại theo phương án đã chọn. Không cần bật Azure chỉ để chuẩn bị các bước local.
- Long Ha khóa oracle, manifest và thiết kế pilot trước G1. Nếu thiếu reviewer, báo đúng số người và giữ chỉ tiêu tác động ở trạng thái chưa đo.
- Giới hạn lưu giữ do team phê duyệt ở G0. Đề xuất giữ Passport của repo demo đến hết kỳ chấm, xóa source tải tạm sau job và chỉ giữ log runner đã rút gọn cần vận hành. Không đưa issue text hoặc secret lên repo công khai.
