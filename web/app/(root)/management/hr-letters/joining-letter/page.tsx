"use client"

import * as React from "react"
import { IconLogin2 } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { FormRow } from "@/components/hr-kit/kit-ui"
import { LetterWorkspace } from "@/components/hr-kit/letter-workspace"
import { b, BnBlock, bnDate, En, LetterMeta } from "@/components/hr-kit/letter-parts"
import { Letterhead, Signatures } from "@/components/hr-kit/print"

export default function JoiningLetterPage() {
  const [appointmentRef, setAppointmentRef] = React.useState("HR/APP/2026/")
  const [recipient, setRecipient] = React.useState(() => b("ব্যবস্থাপনা পরিচালক"))

  return (
    <LetterWorkspace
      icon={IconLogin2}
      title="Joining Letter"
      description="Joining report signed by the employee on the first working day."
      options={() => (
        <>
          <FormRow label="Appointment letter ref.">
            <Input value={appointmentRef} onChange={(e) => setAppointmentRef(e.target.value)} className="h-9" />
          </FormRow>
          <FormRow label="Addressed to (Bangla)" hint="Type in Unicode Bangla; it is shown in SutonnyMJ.">
            <Input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              onBlur={(e) => setRecipient(b(e.target.value))}
              className="h-9 font-sutonny"
            />
          </FormRow>
        </>
      )}
      render={({ employee: e, company }) => (
        <>
          <Letterhead company={company} title={<span className="font-sutonny">{b("যোগদানপত্র")}</span>} />
          <BnBlock className="space-y-4">
            <LetterMeta left={null} right={<>{b("তারিখঃ ")}{bnDate(e.joiningDate)}</>} />
            <p>
              {b("বরাবর,")}<br />
              {b(recipient)}<br />
              <En>{company.name}</En>
            </p>
            <p>{b("বিষয়ঃ চাকুরীতে যোগদান প্রসঙ্গে।")}</p>
            <p>{b("জনাব,")}</p>
            <p>
              {b("সবিনয় নিবেদন এই যে, আপনার প্রতিষ্ঠানের নিয়োগপত্র সূত্র নং ")}
              <En>{appointmentRef}{e.cardNo}</En>
              {b(" অনুযায়ী আমি অদ্য ")}
              {bnDate(e.joiningDate)}
              {b(" তারিখে ")}
              <En>{e.department}</En>
              {b(" বিভাগে ")}
              {e.designationBn}
              {b(" পদে যোগদান করলাম। নিয়োগপত্রে উল্লিখিত সকল শর্তাবলী আমি পড়ে ও বুঝে মেনে নিয়েছি।")}
            </p>
            <p>{b("অতএব, মহোদয়ের নিকট আকুল আবেদন এই যে, আমার যোগদানপত্রটি গ্রহণ করে বাধিত করবেন।")}</p>
            <p className="pt-6">
              {b("বিনীত নিবেদক,")}<br /><br /><br />
              {b("নামঃ ")}{e.nameBn}<br />
              {b("আইডি নংঃ ")}<En>{e.employeeId}</En><br />
              {b("কার্ড নংঃ ")}{e.cardNo}<br />
              {b("পদবীঃ ")}{e.designationBn}<br />
              {b("পিতার নামঃ ")}{e.fatherNameBn}<br />
              {b("ঠিকানাঃ ")}{e.addressBn}
            </p>
            <Signatures labels={[b("শ্রমিকের স্বাক্ষর"), b("বিভাগীয় প্রধান"), b("মানব সম্পদ বিভাগ")]} />
          </BnBlock>
        </>
      )}
    />
  )
}
