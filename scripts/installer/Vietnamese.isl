; Vietnamese overrides for the messages the TOEIC Speaking installer actually shows.
; Loaded after compiler:Default.isl, so any message not listed here falls back to English.
; Written for this project (Inno Setup ships no Vietnamese translation). Keep the %1/[name]
; placeholders and do not add a final period where the English message has none.

[LangOptions]
LanguageName=Tiếng Việt
LanguageID=$042A
LanguageCodePage=0

[Messages]
SetupAppTitle=Cài đặt
SetupWindowTitle=Cài đặt - %1
UninstallAppTitle=Gỡ cài đặt
UninstallAppFullTitle=Gỡ cài đặt %1

InformationTitle=Thông tin
ConfirmTitle=Xác nhận
ErrorTitle=Lỗi

SetupLdrStartupMessage=Chương trình sẽ cài %1. Bạn có muốn tiếp tục?
LdrCannotCreateTemp=Không tạo được file tạm. Đã dừng cài đặt
LdrCannotExecTemp=Không chạy được file trong thư mục tạm. Đã dừng cài đặt

LastErrorMessage=%1.%n%nLỗi %2: %3
SetupFileCorrupt=File cài đặt bị hỏng. Hãy tải lại bản cài.
SetupFileCorruptOrWrongVer=File cài đặt bị hỏng hoặc không khớp phiên bản. Hãy tải lại bản cài.
SetupAlreadyRunning=Trình cài đặt đang chạy rồi.
WindowsVersionNotSupported=Chương trình không hỗ trợ phiên bản Windows trên máy này.
OnlyOnTheseArchitectures=Chương trình chỉ cài được trên Windows dành cho các loại CPU sau:%n%n%1
WinVersionTooLowError=Chương trình cần %1 phiên bản %2 trở lên.
SetupAppRunningError=%1 đang chạy.%n%nHãy tắt app (đóng cửa sổ "TOEIC Speaking") rồi bấm OK để tiếp tục, hoặc Hủy để thoát.
UninstallAppRunningError=%1 đang chạy.%n%nHãy tắt app (đóng cửa sổ "TOEIC Speaking") rồi bấm OK để tiếp tục, hoặc Hủy để thoát.

ErrorCreatingDir=Không tạo được thư mục "%1"

ExitSetupTitle=Thoát cài đặt
ExitSetupMessage=Chưa cài xong. Nếu thoát bây giờ, chương trình sẽ không được cài.%n%nBạn có thể chạy lại trình cài đặt lúc khác.%n%nThoát cài đặt?
AboutSetupMenuItem=&Giới thiệu trình cài đặt...
AboutSetupTitle=Giới thiệu trình cài đặt

ButtonBack=< &Quay lại
ButtonNext=&Tiếp >
ButtonInstall=&Cài đặt
ButtonOK=OK
ButtonCancel=Hủy
ButtonYes=&Có
ButtonYesToAll=Có với &tất cả
ButtonNo=&Không
ButtonNoToAll=K&hông với tất cả
ButtonFinish=&Xong
ButtonBrowse=&Chọn...
ButtonWizardBrowse=C&họn...
ButtonNewFolder=&Tạo thư mục mới

ClickNext=Bấm Tiếp để tiếp tục, hoặc Hủy để thoát.
BrowseDialogTitle=Chọn thư mục
BrowseDialogLabel=Chọn một thư mục trong danh sách rồi bấm OK.
NewFolderName=Thư mục mới

WelcomeLabel1=Cài đặt [name]
WelcomeLabel2=Chương trình sẽ cài [name/ver] lên máy này.

WizardSelectDir=Chọn nơi cài đặt
SelectDirDesc=Cài [name] vào đâu?
SelectDirLabel3=[name] sẽ được cài vào thư mục sau.
SelectDirBrowseLabel=Bấm Tiếp để tiếp tục. Muốn chọn thư mục khác thì bấm Chọn.
DiskSpaceGBLabel=Cần ít nhất [gb] GB dung lượng trống.
DiskSpaceMBLabel=Cần ít nhất [mb] MB dung lượng trống.
DiskSpaceWarningTitle=Không đủ dung lượng
DiskSpaceWarning=Cần ít nhất %1 KB dung lượng trống, nhưng ổ đã chọn chỉ còn %2 KB.%n%nVẫn tiếp tục?
DirExistsTitle=Thư mục đã có
DirExists=Thư mục:%n%n%1%n%nđã có. Vẫn cài vào thư mục này?

WizardSelectTasks=Tùy chọn thêm
SelectTasksDesc=Bạn muốn trình cài làm thêm việc gì?
SelectTasksLabel2=Chọn những việc trình cài sẽ làm thêm khi cài [name], rồi bấm Tiếp.

WizardReady=Sẵn sàng cài đặt
ReadyLabel1=Đã sẵn sàng cài [name] lên máy này.
ReadyLabel2a=Bấm Cài đặt để tiếp tục, hoặc Quay lại nếu muốn xem lại hay đổi tùy chọn.
ReadyLabel2b=Bấm Cài đặt để tiếp tục.
ReadyMemoDir=Nơi cài đặt:
ReadyMemoTasks=Tùy chọn thêm:

WizardPreparing=Chuẩn bị cài đặt
PreparingDesc=Đang chuẩn bị cài [name] lên máy này.
CannotContinue=Không thể tiếp tục. Bấm Hủy để thoát.
ApplicationsFound=Các chương trình sau đang dùng những file cần cập nhật. Nên để trình cài tự đóng chúng.
ApplicationsFound2=Các chương trình sau đang dùng những file cần cập nhật. Nên để trình cài tự đóng chúng. Cài xong, trình cài sẽ thử mở lại chúng.
CloseApplications=&Tự đóng các chương trình này
DontCloseApplications=&Không đóng
ErrorCloseApplications=Không tự đóng được hết các chương trình. Hãy tự đóng những chương trình đang dùng file cần cập nhật rồi tiếp tục.

WizardInstalling=Đang cài đặt
InstallingLabel=Đợi một chút trong lúc cài [name] lên máy này.

FinishedHeadingLabel=Đã cài xong [name]
FinishedLabelNoIcons=Đã cài xong [name].
FinishedLabel=Đã cài xong [name]. Mở app bằng lối tắt "TOEIC Speaking" ở Start menu hoặc ngoài màn hình.
ClickFinish=Bấm Xong để đóng trình cài đặt.
RunEntryExec=Mở %1
RunEntryShellExec=Xem %1

SetupAborted=Chưa cài xong.%n%nHãy sửa lỗi rồi chạy lại trình cài đặt.
AbortRetryIgnoreSelectAction=Chọn cách xử lý
AbortRetryIgnoreRetry=&Thử lại
AbortRetryIgnoreIgnore=&Bỏ qua lỗi và tiếp tục
AbortRetryIgnoreCancel=Hủy cài đặt
RetryCancelSelectAction=Chọn cách xử lý
RetryCancelRetry=&Thử lại
RetryCancelCancel=Hủy

StatusClosingApplications=Đang đóng các chương trình...
StatusCreateDirs=Đang tạo thư mục...
StatusExtractFiles=Đang giải nén file...
StatusCreateIcons=Đang tạo lối tắt...
StatusCreateRegistryEntries=Đang ghi registry...
StatusSavingUninstall=Đang lưu thông tin gỡ cài đặt...
StatusRunProgram=Đang hoàn tất...
StatusRollback=Đang hoàn tác thay đổi...

ErrorExecutingProgram=Không chạy được file:%n%1
ErrorCopying=Có lỗi khi chép file:
ErrorReplacingExistingFile=Có lỗi khi thay file cũ:

ConfirmUninstall=Gỡ hẳn %1? Bài thi và bản ghi âm của bạn vẫn được giữ lại.
UninstallStatusLabel=Đợi một chút trong lúc gỡ %1 khỏi máy.
UninstalledAll=Đã gỡ xong %1.
UninstalledMost=Đã gỡ %1.%n%nMột vài mục không xóa được, bạn có thể tự xóa.
WizardUninstalling=Đang gỡ cài đặt
StatusUninstalling=Đang gỡ %1...

ShutdownBlockReasonInstallingApp=Đang cài %1.
ShutdownBlockReasonUninstallingApp=Đang gỡ %1.

[CustomMessages]
NameAndVersion=%1 phiên bản %2
AdditionalIcons=Lối tắt:
CreateDesktopIcon=Tạo lối tắt ngoài &màn hình
UninstallProgram=Gỡ %1
LaunchProgram=Mở %1
