"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTranslation } from "@/i18n";

export type LegalDocType = "terms" | "privacy" | "help";

type LegalSection = { title: string; body: string };
type LegalContent = { heading: string; sections: LegalSection[] };

/**
 * LegalDocsDialog — scrollable dialog with the platform's Terms of Use,
 * Privacy Policy, and Help content. Locale-aware (Arabic / English) via the
 * useTranslation locale, with no dependency on the i18n dictionary files.
 * Each section is intentionally short (1-3 lines) for quick in-app reading.
 */
const LEGAL_CONTENT: Record<LegalDocType, Record<"ar" | "en", LegalContent>> = {
  terms: {
    ar: {
      heading: "شروط الاستخدام",
      sections: [
        {
          title: "التعريف والقبول",
          body: "منصة مسار إكس منصة رقمية سعودية لخدمات الشحن واللوجستيات تربط التجار والأفراد بشركات النقل المعتمدة. باستخدامك المنصة تقر بقبول هذه الشروط والالتزام بها، وتُعد النسخة العربية هي المرجع المعتمد عند أي تعارض في التفسير.",
        },
        {
          title: "الخدمات",
          body: "توفر المنصة إنشاء الشحنات وتتبعها، وإدارة المحفظة والفواتير، وخدمة الدفع عند الاستلام (COD) بالتنسيق مع شركات النقل، وذلك في حدود المدن والخدمات المتاحة وقت الطلب.",
        },
        {
          title: "الحساب والمحفظة",
          body: "يلزمك إنشاء حساب بمعلومات صحيحة ومحدثة والحفاظ على سرية بيانات الدخول. تُستخدم المحفظة الرقمية لشحن الرصيد وتسوية قيمة الشحنات، ولا يُعد رصيدها وديعة بنكية ولا يُستخدم لأي غرض استثماري.",
        },
        {
          title: "الدفع والتحصيل (COD)",
          body: "يمكنك الدفع من المحفظة أو عند الاستلام. في خدمة الدفع عند الاستلام تتولى المنصة تحصيل المبالغ من المستلم ثم تسويتها إلى حسابك بعد خصم رسوم الخدمة وفق جدول العمولات المعلن في المنصة.",
        },
        {
          title: "الشحنات والمسؤولية",
          body: "تُوزن الشحنات وتُقاس لدى شركة النقل، والوزن الفعلي أو الحجمي (أيهما أكبر) هو المعتمد في حساب التكلفة. يتحمل المرسل مسؤولية التغليف المناسب والمحتويات المصرح بها، وتخضع مطالبات التلف أو الفقد للحدود والمدد النظامية المعمول بها.",
        },
        {
          title: "الاستخدام الممنوع",
          body: "يُحظر استخدام المنصة لأي غرض غير مشروع، أو لإرسال مواد محظورة نظاماً (كالمواد الخطرة أو المقلدة)، أو لانتحال هوية الآخرين، أو للتلاعب بالأسعار والعروض. وتحتفظ المنصة بحق تقييد أو إيقاف الحسابات المخالفة.",
        },
        {
          title: "إخلاء المسؤولية",
          body: "تُقدَّم الخدمات على حالها دون أي ضمانات صريحة أو ضمنية، ولا تتحمل المنصة مسؤولية الأضرار غير المباشرة الناتجة عن التأخير أو الظروف القاهرة أو أعمال الغير.",
        },
        {
          title: "القانون الواجب التطبيق",
          body: "تخضع هذه الشروط للأنظمة المعمول بها في المملكة العربية السعودية، وتختص الجهات القضائية السعودية بأي نزاع ينشأ عنها أو عن استخدام المنصة.",
        },
      ],
    },
    en: {
      heading: "Terms of Use",
      sections: [
        {
          title: "Definitions & Acceptance",
          body: "Masar X is a Saudi digital shipping and logistics platform connecting merchants and individuals with approved carriers. By using the platform you accept these terms and agree to be bound by them; the Arabic version prevails in case of any conflict.",
        },
        {
          title: "Services",
          body: "The platform enables shipment creation and tracking, wallet and invoice management, and Cash-on-Delivery (COD) services coordinated with carriers, within the cities and services available at the time of request.",
        },
        {
          title: "Account & Wallet",
          body: "You must register with accurate, up-to-date information and keep your credentials confidential. The digital wallet is used to top up your balance and settle shipping fees; it is not a bank deposit and earns no returns.",
        },
        {
          title: "Payment & COD Collection",
          body: "You may pay from your wallet or on delivery. For COD shipments, the platform collects the amount from the recipient and settles it to your account after deducting service fees per the fee schedule published in the platform.",
        },
        {
          title: "Shipments & Liability",
          body: "Parcels are weighed and measured by the carrier, and the greater of actual or volumetric weight determines the cost. The sender is responsible for proper packaging and declared contents; damage or loss claims are subject to statutory limits and deadlines.",
        },
        {
          title: "Prohibited Use",
          body: "Using the platform for unlawful purposes, shipping prohibited items (such as hazardous or counterfeit goods), impersonating others, or manipulating prices and offers is forbidden. The platform may restrict or suspend violating accounts.",
        },
        {
          title: "Disclaimer of Liability",
          body: "Services are provided on an \"as is\" basis without express or implied warranties, and the platform is not liable for indirect damages arising from delays, force majeure, or third-party acts.",
        },
        {
          title: "Governing Law",
          body: "These terms are governed by the laws of the Kingdom of Saudi Arabia, and Saudi courts have exclusive jurisdiction over any dispute arising from them or from use of the platform.",
        },
      ],
    },
  },
  privacy: {
    ar: {
      heading: "سياسة الخصوصية",
      sections: [
        {
          title: "البيانات المجموعة",
          body: "نجمع بيانات الحساب (الاسم، الجوال، البريد الإلكتروني، رقم الهوية أو السجل التجاري)، وعناوين الشحن والاستلام، وبيانات الاستخدام والجهاز، وذلك بقدر ما يلزم لتقديم الخدمة.",
        },
        {
          title: "أغراض الاستخدام",
          body: "نستخدم بياناتك لإنشاء الشحنات وتتبعها، وإدارة المحفظة والفواتير، وإرسال إشعارات الخدمة، وتحسين جودة المنصة وأمانها.",
        },
        {
          title: "معالجة المدفوعات",
          body: "تُعالَج المدفوعات الإلكترونية عبر بوابة ميسر (Moyasar)، ولا نقوم بتخزين بيانات بطاقاتك البنكية على أنظمتنا في أي حال.",
        },
        {
          title: "مشاركة البيانات",
          body: "نشارك الحد الأدنى اللازم من البيانات (الاسم، العنوان، رقم الجوال) مع شركات النقل لتنفيذ الشحن وتسليمه، ولا نبيع بياناتك لأي طرف ثالث لأغراض تسويقية.",
        },
        {
          title: "حقوق المستخدم",
          body: "يحق لك طلب الوصول إلى بياناتك أو تصحيحها أو حذفها بما لا يتعارض مع الالتزامات النظامية، كما يمكنك إلغاء الاشتراك في الإشعارات التسويقية في أي وقت.",
        },
        {
          title: "التواصل",
          body: "لأي استفسار يتعلق بالخصوصية يمكنك التواصل عبر البريد support@msarex.com، وتُحدَّث قنوات التواصل الرسمية لاحقاً.",
        },
      ],
    },
    en: {
      heading: "Privacy Policy",
      sections: [
        {
          title: "Data We Collect",
          body: "We collect account details (name, phone, email, national ID or CR number), pickup and delivery addresses, and usage and device data, only to the extent necessary to provide the service.",
        },
        {
          title: "Use of Data",
          body: "Your data is used to create and track shipments, manage the wallet and invoices, send service notifications, and improve the security and quality of the platform.",
        },
        {
          title: "Payment Processing",
          body: "Online payments are processed through the Moyasar payment gateway, and your card details are never stored on our systems.",
        },
        {
          title: "Data Sharing",
          body: "We share the minimum necessary data (name, address, phone number) with carriers to execute and deliver shipments, and we never sell your data to third parties for marketing purposes.",
        },
        {
          title: "Your Rights",
          body: "You may request access to, correction, or deletion of your data where consistent with legal obligations, and you can opt out of marketing notifications at any time.",
        },
        {
          title: "Contact",
          body: "For privacy-related inquiries contact us at support@msarex.com; official contact channels will be updated later.",
        },
      ],
    },
  },
  help: {
    ar: {
      heading: "مساعدة",
      sections: [
        {
          title: "قنوات الدعم",
          body: "البريد الإلكتروني: support@msarex.com. ملاحظة: هذه القنوات تُحدَّث رسمياً لاحقاً، وتُعتمد القنوات المعلنة في المنصة وقتها.",
        },
        {
          title: "ساعات العمل",
          body: "فريق الدعم متاح من الأحد إلى الخميس، من 9 صباحاً حتى 6 مساءً بتوقيت السعودية، وقد تختلف أوقات الاستجابة خلال العطلات الرسمية.",
        },
        {
          title: "خطوات سريعة",
          body: "لتتبع شحنة استخدم خانة التتبع في الصفحة الرئيسية. لشحن رصيدك انتقل إلى صفحة المحفظة واختر شحن المحفظة.",
        },
      ],
    },
    en: {
      heading: "Help",
      sections: [
        {
          title: "Support Channels",
          body: "Email: support@msarex.com. Note: these channels will be officially updated later, and the channels announced on the platform will then apply.",
        },
        {
          title: "Working Hours",
          body: "The support team is available Sunday to Thursday, 9 AM to 6 PM (Saudi time); response times may vary during public holidays.",
        },
        {
          title: "Quick Steps",
          body: "To track a shipment, use the tracking box on the home page. To top up your balance, open the Wallet page and choose top up wallet.",
        },
      ],
    },
  },
};

export function LegalDocsDialog({
  open,
  onOpenChange,
  doc,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: LegalDocType;
}) {
  const { locale } = useTranslation();
  const content = LEGAL_CONTENT[doc][locale === "en" ? "en" : "ar"];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{content.heading}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {content.sections.map((section) => (
            <section key={section.title}>
              <h3 className="text-sm font-semibold">{section.title}</h3>
              <p className="text-sm text-muted-foreground leading-6">{section.body}</p>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
