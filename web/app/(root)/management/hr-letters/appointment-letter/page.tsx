"use client"

import * as React from "react"
import { addMonths, format } from "date-fns"
import { IconFileCertificate } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { DateField, FormRow } from "@/components/hr-kit/kit-ui"
import { LetterWorkspace } from "@/components/hr-kit/letter-workspace"
import { b, BnBlock, bnDate, bnMoney, En, LetterMeta } from "@/components/hr-kit/letter-parts"
import { InfoTable, Letterhead, Signatures } from "@/components/hr-kit/print"
import { otRate, salaryBreakup } from "@/lib/services/hr-kit"

export default function AppointmentLetterPage() {
  const [refNo, setRefNo] = React.useState("HR/APP/2026/")
  const [issueDate, setIssueDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [probationMonths, setProbationMonths] = React.useState("3")

  return (
    <LetterWorkspace
      icon={IconFileCertificate}
      title="Appointment Letter"
      description="Bangla appointment letter with the salary breakup and service terms."
      options={() => (
        <>
          <FormRow label="Reference no.">
            <Input value={refNo} onChange={(e) => setRefNo(e.target.value)} className="h-9" />
          </FormRow>
          <FormRow label="Issue date">
            <DateField value={issueDate} onChange={setIssueDate} />
          </FormRow>
          <FormRow label="Probation (months)" hint="Workers: 3 months, staff: 6 months (Labour Act §4)">
            <Input type="number" min={0} max={12} value={probationMonths} onChange={(e) => setProbationMonths(e.target.value)} className="h-9" />
          </FormRow>
        </>
      )}
      render={({ employee: e, company }) => {
        const s = salaryBreakup(e.grossSalary)
        const probationEnd = format(addMonths(new Date(`${e.joiningDate}T00:00:00`), Number(probationMonths) || 0), "yyyy-MM-dd")
        return (
          <>
            <Letterhead company={company} title={<span className="font-sutonny">{b("নিয়োগপত্র")}</span>} />
            <BnBlock className="space-y-3">
              <LetterMeta
                left={
                  <>
                    {b("সূত্রঃ ")}
                    <En>{refNo}{e.cardNo}</En>
                  </>
                }
                right={<>{b("তারিখঃ ")}{bnDate(issueDate)}</>}
              />
              <p>
                {b("নামঃ ")}{e.nameBn}<br />
                {b("পিতার নামঃ ")}{e.fatherNameBn}<br />
                {b("মাতার নামঃ ")}{e.motherNameBn}<br />
                {b("ঠিকানাঃ ")}{e.addressBn}
              </p>
              <p>{b("বিষয়ঃ নিয়োগপত্র।")}</p>
              <p>
                {b("জনাব/জনাবা, আপনার আবেদন ও সাক্ষাৎকারের ভিত্তিতে আপনাকে অত্র প্রতিষ্ঠানে ")}
                {e.designationBn}
                {b(" পদে নিম্নলিখিত শর্তে ")}
                {bnDate(e.joiningDate)}
                {b(" তারিখ হতে নিয়োগ প্রদান করা হলো। আপনার আইডি নং ")}
                <En>{e.employeeId}</En>
                {b(", কার্ড নং ")}
                {e.cardNo}
                {b(", গ্রেড ")}
                <En>{e.grade}</En>
                {b("।")}
              </p>
              <div>
                <p className="mb-1">{b("১। বেতন ও ভাতাদি (মাসিক):")}</p>
                <InfoTable
                  rows={[
                    [b("মূল বেতন"), `${bnMoney(s.basic)} ${b("টাকা")}`],
                    [b("বাড়ি ভাড়া (মূল বেতনের ৫০%)"), `${bnMoney(s.houseRent)} ${b("টাকা")}`],
                    [b("চিকিৎসা ভাতা"), `${bnMoney(s.medical)} ${b("টাকা")}`],
                    [b("যাতায়াত ভাতা"), `${bnMoney(s.transport)} ${b("টাকা")}`],
                    [b("খাদ্য ভাতা"), `${bnMoney(s.food)} ${b("টাকা")}`],
                    [<strong key="g">{b("সর্বমোট")}</strong>, <strong key="v">{`${bnMoney(s.gross)} ${b("টাকা")}`}</strong>],
                  ]}
                />
              </div>
              <p>
                {b("২। অতিরিক্ত কর্মঘণ্টার (ওভারটাইম) হার ঘণ্টা প্রতি ")}
                {otRate(s.basic).toFixed(2)}
                {b(" টাকা (মূল বেতনের দ্বিগুণ হারে)।")}
              </p>
              <p>
                {b("৩। শিক্ষানবিশকাল ")}
                {probationMonths}
                {b(" মাস, যা ")}
                {bnDate(probationEnd)}
                {b(" তারিখে শেষ হবে। সন্তোষজনক কাজের ভিত্তিতে চাকুরী স্থায়ী করা হবে।")}
              </p>
              <p>{b("৪। দৈনিক কর্মঘণ্টা ৮ ঘণ্টা, সাপ্তাহিক ছুটি শুক্রবার। বছরে নৈমিত্তিক ছুটি ১০ দিন, অসুস্থতা ছুটি ১৪ দিন, উৎসব ছুটি ১১ দিন এবং প্রতি ১৮ কর্মদিবসে ১ দিন অর্জিত ছুটি প্রাপ্য হবেন। মহিলা শ্রমিকগণ ১৬ সপ্তাহ মাতৃত্বকালীন ছুটি পাবেন।")}</p>
              <p>{b("৫। চাকুরী হতে ইস্তফা দিতে চাইলে স্থায়ী শ্রমিককে ৬০ দিনের এবং কর্তৃপক্ষ কর্তৃক চাকুরী অবসানের ক্ষেত্রে ১২০ দিনের নোটিশ অথবা নোটিশের পরিবর্তে মজুরী প্রদান করতে হবে।")}</p>
              <p>{b("৬। কোম্পানীর প্রচলিত সকল নিয়ম-কানুন ও বাংলাদেশ শ্রম আইন, ২০০৬ (সংশোধিত) মেনে চলতে আপনি বাধ্য থাকবেন।")}</p>
              <p>{b("উপরোক্ত শর্তাবলী মেনে নিয়ে নিয়োগপত্রের অনুলিপিতে স্বাক্ষর করে যোগদানের জন্য অনুরোধ করা হলো।")}</p>
              <Signatures labels={[b("শ্রমিকের স্বাক্ষর ও তারিখ"), b("প্রশাসনিক কর্মকর্তা"), b("কর্তৃপক্ষের স্বাক্ষর")]} />
            </BnBlock>
          </>
        )
      }}
    />
  )
}
