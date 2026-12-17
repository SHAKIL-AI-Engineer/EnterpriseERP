import * as React from "react"
import { format, isValid } from "date-fns"
import { toBanglaBijoy } from "@/lib/bangla"

export type IdCardLang = "bn" | "en"

export interface IdCardEmployee {
    key: string
    employeeId: string
    punchNumber?: number
    nameEn: string
    /** Bangla name as saved in HR (usually Bijoy/SutonnyMJ text). */
    nameBn?: string
    designation?: string
    department?: string
    section?: string
    joinDate?: string
    dateOfBirth?: string
    bloodGroup?: string
    phone?: string
    nid?: string
    emergencyName?: string
    emergencyPhone?: string
    address?: string
    /** Photo as a data URL (loaded with the user's session so printing and PDF can use it). */
    photo?: string
}

export interface IdCardCompany {
    nameEn: string
    nameBn?: string
    addressEn?: string
    addressBn?: string
    phone?: string
    email?: string
    website?: string
    logo?: string
    signature?: string
}

export interface IdCardOptions {
    issueDate: Date
    validUntil: Date
}

export interface IdCardProps {
    employee: IdCardEmployee
    company: IdCardCompany
    options: IdCardOptions
    lang: IdCardLang
}

/** Card size: ISO/IEC 7810 ID-1 (CR80), portrait. */
export const CARD_W_MM = 54
export const CARD_H_MM = 85.6

const LABELS = {
    en: {
        idNo: "ID No",
        designation: "Designation",
        department: "Department",
        section: "Section",
        joinDate: "Joining Date",
        blood: "Blood Group",
        phone: "Mobile",
        nid: "NID No",
        dob: "Date of Birth",
        emergency: "Emergency Contact",
        address: "Address",
        issued: "Issue Date",
        valid: "Valid Till",
        cardTitle: "EMPLOYEE ID CARD",
        returnTo: "If found, please return to:",
        authSign: "Authorized Signature",
        holderSign: "Card Holder",
        property: "This card is the property of the company and must be worn at all times on the premises.",
    },
    bn: {
        idNo: "আইডি নং",
        designation: "পদবি",
        department: "বিভাগ",
        section: "সেকশন",
        joinDate: "যোগদানের তারিখ",
        blood: "রক্তের গ্রুপ",
        phone: "মোবাইল",
        nid: "জাতীয় পরিচয়পত্র",
        dob: "জন্ম তারিখ",
        emergency: "জরুরি যোগাযোগ",
        address: "ঠিকানা",
        issued: "ইস্যুর তারিখ",
        valid: "মেয়াদ",
        cardTitle: "পরিচয়পত্র",
        returnTo: "কার্ডটি পাওয়া গেলে নিম্ন ঠিকানায় ফেরত দেওয়ার অনুরোধ রইল:",
        authSign: "কর্তৃপক্ষের স্বাক্ষর",
        holderSign: "কার্ডধারীর স্বাক্ষর",
        property: "এই কার্ডটি প্রতিষ্ঠানের সম্পত্তি। কর্মস্থলে সর্বদা কার্ডটি পরিধান করুন।",
    },
} as const

export type IdCardLabels = { [K in keyof (typeof LABELS)["en"]]: string }

const BENGALI = /[ঀ-৿]/
const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"]

/**
 * Text helpers for one card in one language. In Bangla, Bangla text is shown in SutonnyMJ (Unicode is converted
 * to Bijoy; saved Bijoy values are shown as they are); English values keep the normal font.
 */
export function useCardText(props: IdCardProps) {
    const { lang, employee, company, options } = props
    const bn = lang === "bn"
    const t: IdCardLabels = LABELS[lang]

    const L = (text?: string | null, legacy = false): React.ReactNode => {
        if (!text) return ""
        if (!bn) return text
        if (BENGALI.test(text)) return <span className="sut">{toBanglaBijoy(text)}</span>
        if (legacy) return <span className="sut">{text}</span>
        return text
    }
    const num = (v: string) => (bn ? v.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]) : v)
    const date = (v?: string | Date | null) => {
        if (!v) return ""
        const d = v instanceof Date ? v : new Date(v)
        return isValid(d) ? L(num(format(d, "dd/MM/yyyy"))) : ""
    }
    /** Numbers such as a phone number: Bangla digits in Bangla. */
    const n = (v?: string | null) => (v ? L(num(v)) : "")

    return {
        t,
        bn,
        L,
        date,
        n,
        name: bn && employee.nameBn ? L(employee.nameBn, true) : employee.nameEn,
        /** The English name, shown under the Bangla name on Bangla cards. */
        subName: bn && employee.nameBn ? employee.nameEn : "",
        companyName: bn && company.nameBn ? L(company.nameBn, true) : company.nameEn,
        companyAddress: bn && company.addressBn ? L(company.addressBn, true) : company.addressEn || "",
        issued: date(options.issueDate),
        valid: date(options.validUntil),
    }
}

export function initials(name: string) {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join("")
}
