/**
 * Generic (unbranded) EKON contract templates for EKON CRM clients.
 * Layout rules: numbered Basic Terms, initials footer, buyer named without "and/or assigns"
 * (assignability lives in Section 13.2), "No Further Assignment" as Section 10 of the Assignment.
 *
 * IMPORTANT: these are starting templates, not legal advice. Have a licensed attorney review them
 * (and adjust for state-specific wholesaling rules) before clients use them.
 */

export type Company = {
  companyName: string; signerName: string; signerTitle?: string; email?: string; phone?: string; address?: string;
};

export type PsaData = {
  sellerName: string; sellerEmail?: string; sellerPhone?: string;
  seller2Name?: string; seller2Email?: string; seller2Phone?: string;
  propertyAddress: string; propertyState: string; apn?: string;
  price: number; emd: number; emdDays: number;
  closingDate: string; titleCompany: string; inspectionDays: number;
  closingCosts: "buyer" | "split" | "seller";
  additionalTerms?: string;
};

export type AssignmentData = {
  assigneeCompany: string; assigneeSignerName: string; assigneeEmail?: string; assigneePhone?: string;
  sellerNames: string; propertyAddress: string; propertyState: string;
  originalContractDate: string; originalPrice: number;
  assignmentFee: number; assigneeDeposit: number; depositDays: number;
  closingDate: string; titleCompany: string;
  additionalTerms?: string;
};

export type Section = { n: string; heading: string; paras: string[] };
export type Built = { title: string; intro: string; basicTerms: [string, string][]; sections: Section[]; initialsRoles: string[] };

export const money = (n: number) =>
  "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const longDate = (iso: string) => {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00Z" : iso);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
};

const buyerLine = (c: Company) => c.companyName;

export function buildPsa(d: PsaData, c: Company): Built {
  const sellers = [d.sellerName, d.seller2Name].filter(Boolean).join(" and ");
  const costs = {
    buyer: "Buyer pays all customary closing costs, including title insurance and settlement fees. Seller pays any liens, judgments, mortgage payoffs, and prorated property taxes owed through the Closing Date.",
    split: "Closing costs are split between Buyer and Seller as is customary in the county where the Property is located. Seller pays any liens, judgments, mortgage payoffs, and prorated property taxes owed through the Closing Date.",
    seller: "Seller pays all closing costs, including title insurance and settlement fees, in addition to any liens, judgments, mortgage payoffs, and prorated property taxes owed through the Closing Date.",
  }[d.closingCosts];

  const sections: Section[] = [
    { n: "2", heading: "Purchase and Sale", paras: [
      `Seller agrees to sell and Buyer agrees to buy the Property, together with all improvements and fixtures, for the Purchase Price. The balance of the Purchase Price, after credit for the Earnest Money, is payable at Closing in cash or other immediately available funds.`,
    ]},
    { n: "3", heading: "Earnest Money", paras: [
      `Buyer will deposit the Earnest Money with the Closing Agent within ${d.emdDays} business day${d.emdDays === 1 ? "" : "s"} after the Effective Date. The Earnest Money will be credited to Buyer at Closing. It will be returned to Buyer if Buyer terminates this Agreement during the Inspection Period, if Seller defaults, or if this Agreement otherwise terminates under its terms without a default by Buyer.`,
    ]},
    { n: "4", heading: "Inspection Period and Access", paras: [
      `For ${d.inspectionDays} days after the Effective Date (the "Inspection Period"), Buyer may inspect the Property for any reason. Buyer may terminate this Agreement by written notice to Seller before the Inspection Period ends, and the Earnest Money will be returned to Buyer.`,
      `Upon reasonable notice, Seller will give Buyer and Buyer's inspectors, contractors, lenders, partners, and prospective purchasers access to the Property until Closing to inspect, appraise, measure, photograph, and show the Property.`,
    ]},
    { n: "5", heading: "Title", paras: [
      `Seller will convey marketable title to the Property by general warranty deed (or the deed customarily used in the state where the Property is located), free of all liens and encumbrances except those accepted by Buyer in writing. Any mortgages, liens, or judgments against the Property will be paid from Seller's proceeds at Closing.`,
      `If the title commitment shows a defect Buyer does not accept, Buyer may notify Seller, and Seller will have a reasonable time to cure it. If the defect is not cured by the Closing Date, Buyer may extend Closing to allow the cure or terminate this Agreement and receive the Earnest Money back.`,
    ]},
    { n: "6", heading: "Closing", paras: [
      `Closing will take place through the Closing Agent on or before the Closing Date, or on another date the parties agree to in writing. Closing may be conducted by mail-away, remote, or electronic signing.`,
      `Property taxes, rents, and utilities will be prorated as of the Closing Date. ${costs}`,
    ]},
    { n: "7", heading: "Condition of Property", paras: [
      `Buyer is purchasing the Property "AS IS, WHERE IS," and Seller is not required to make any repairs. Seller will maintain the Property in substantially the same condition as on the Effective Date until Closing and will disclose any known material defects as required by law.`,
    ]},
    { n: "8", heading: "Possession", paras: [
      `Seller will deliver possession of the Property to Buyer at Closing, vacant and free of occupants, unless otherwise stated in Additional Terms.`,
    ]},
    { n: "9", heading: "Risk of Loss", paras: [
      `Seller bears the risk of loss until Closing. If the Property is materially damaged before Closing, Buyer may terminate this Agreement and receive the Earnest Money back, or proceed to Closing and receive an assignment of Seller's insurance proceeds.`,
    ]},
    { n: "10", heading: "Default", paras: [
      `If Seller fails to perform, Buyer may seek specific performance or terminate this Agreement and receive the Earnest Money back. If Buyer fails to perform after the Inspection Period, Seller's sole remedy is to retain the Earnest Money as liquidated damages.`,
    ]},
    { n: "11", heading: "Seller's Representations", paras: [
      `Seller represents that Seller is the owner of record of the Property and has full authority to sign this Agreement; that Seller has not entered into any other agreement to sell, lease, or option the Property; and that Seller will not further encumber the Property before Closing.`,
    ]},
    { n: "12", heading: "Buyer's Disclosure", paras: [
      `Seller understands that Buyer is a real estate investor purchasing the Property for its own account, that Buyer may assign this Agreement or resell the Property for a profit, and that Buyer is not acting as Seller's real estate agent or broker. Seller has had the opportunity to seek independent legal and financial advice before signing.`,
    ]},
    { n: "13", heading: "General Terms", paras: [
      `13.1 Entire Agreement. This Agreement is the entire agreement between the parties and may be changed only in a writing signed by both parties.`,
      `13.2 Assignment. Buyer may assign this Agreement, in whole or in part, without Seller's consent. Upon assignment, the assignee assumes Buyer's obligations under this Agreement.`,
      `13.3 Notices. Notices may be delivered by email or text message to the addresses and numbers provided by the parties.`,
      `13.4 Electronic Signatures. This Agreement may be signed electronically and in counterparts, each of which is an original and all of which together are one agreement.`,
      `13.5 Governing Law. This Agreement is governed by the laws of the State of ${d.propertyState}.`,
      `13.6 Time. Time is of the essence. If a deadline falls on a weekend or legal holiday, it moves to the next business day.`,
      `13.7 Severability. If any provision is found unenforceable, the remaining provisions remain in effect.`,
    ]},
  ];
  if (d.additionalTerms?.trim()) sections.push({ n: "14", heading: "Additional Terms", paras: d.additionalTerms.trim().split(/\n{2,}|\r?\n/).filter(Boolean) });

  return {
    title: "Purchase and Sale Agreement",
    intro: `This Purchase and Sale Agreement ("Agreement") is made between the Seller and Buyer named below for the purchase of the Property described below. The "Effective Date" is the date of the last signature on this Agreement.`,
    basicTerms: [
      ["Seller", sellers],
      ["Buyer", buyerLine(c)],
      ["Property", d.propertyAddress + (d.apn ? ` (APN ${d.apn})` : "") + ", together with its legal description as stated in the title commitment"],
      ["Purchase Price", money(d.price)],
      ["Earnest Money", `${money(d.emd)}, deposited with the Closing Agent within ${d.emdDays} business day${d.emdDays === 1 ? "" : "s"} after the Effective Date`],
      ["Closing Date", `On or before ${longDate(d.closingDate)}`],
      ["Closing Agent", d.titleCompany],
      ["Inspection Period", `${d.inspectionDays} days after the Effective Date`],
      ["Closing Costs", { buyer: "Paid by Buyer (see Section 6)", split: "Split as customary (see Section 6)", seller: "Paid by Seller (see Section 6)" }[d.closingCosts]],
    ],
    sections,
    initialsRoles: ["Seller", "Buyer"],
  };
}

export function buildAssignment(d: AssignmentData, c: Company): Built {
  const sections: Section[] = [
    { n: "2", heading: "Assignment", paras: [
      `Assignor assigns to Assignee all of Assignor's rights, title, and interest as buyer under the purchase and sale agreement for the Property dated ${longDate(d.originalContractDate)}, between Assignor and the Seller, together with any amendments or addenda thereto (the "Purchase Agreement").`,
    ]},
    { n: "3", heading: "Assumption", paras: [
      `Assignee accepts this assignment and assumes and agrees to perform all of the buyer's obligations under the Purchase Agreement, including payment of the Purchase Price and any closing costs allocated to the buyer.`,
    ]},
    { n: "4", heading: "Assignment Fee", paras: [
      `Assignee will pay the Assignment Fee to Assignor at Closing through the Closing Agent. Assignee authorizes and directs the Closing Agent to show the Assignment Fee on the settlement statement and disburse it to Assignor at Closing.`,
    ]},
    { n: "5", heading: "Assignee Deposit", paras: [
      `Assignee will deposit the Assignee Deposit with the Closing Agent within ${d.depositDays} business day${d.depositDays === 1 ? "" : "s"} after this Assignment is signed. The Assignee Deposit will be credited toward the Assignment Fee at Closing. It is non-refundable to Assignee unless the Seller defaults under the Purchase Agreement or the Seller cannot deliver marketable title.`,
    ]},
    { n: "6", heading: "Condition and Due Diligence", paras: [
      `Assignee has inspected the Property, or has had the opportunity to do so, and accepts it "AS IS, WHERE IS." Assignor makes no representations about the condition, value, square footage, rents, or title of the Property. Assignee is relying solely on its own investigation.`,
    ]},
    { n: "7", heading: "Closing", paras: [
      `Assignee will close on or before the Closing Date. If Assignee fails to close as required, Assignor may retain the Assignee Deposit, this Assignment will terminate, and all rights under the Purchase Agreement will revert to Assignor.`,
    ]},
    { n: "8", heading: "Indemnification", paras: [
      `Assignee will indemnify and hold Assignor harmless from any claims, losses, or expenses arising from Assignee's performance or failure to perform under the Purchase Agreement after the date of this Assignment.`,
    ]},
    { n: "9", heading: "Assignor's Representations", paras: [
      `Assignor represents that the Purchase Agreement is in effect and that Assignor has not previously assigned it.`,
    ]},
    { n: "10", heading: "No Further Assignment", paras: [
      `Assignee may not assign, transfer, or re-assign this Assignment or the Purchase Agreement, in whole or in part, without Assignor's prior written consent. Any assignment or transfer made without that consent is void. If Assignor consents to a further assignment, Assignor is entitled to fifty percent (50%) of any additional assignment fee or other consideration Assignee receives for it.`,
    ]},
    { n: "11", heading: "General Terms", paras: [
      `11.1 Entire Agreement. This Assignment is the entire agreement between Assignor and Assignee regarding its subject and may be changed only in a writing signed by both.`,
      `11.2 Electronic Signatures. This Assignment may be signed electronically and in counterparts.`,
      `11.3 Governing Law. This Assignment is governed by the laws of the State of ${d.propertyState}.`,
      `11.4 Severability. If any provision is found unenforceable, the remaining provisions remain in effect.`,
    ]},
  ];
  if (d.additionalTerms?.trim()) sections.push({ n: "12", heading: "Additional Terms", paras: d.additionalTerms.trim().split(/\n{2,}|\r?\n/).filter(Boolean) });

  return {
    title: "Assignment of Contract",
    intro: `This Assignment of Contract ("Assignment") is made between the Assignor and Assignee named below. It is effective on the date of the last signature.`,
    basicTerms: [
      ["Assignor", buyerLine(c)],
      ["Assignee", d.assigneeCompany],
      ["Seller", d.sellerNames],
      ["Property", d.propertyAddress],
      ["Purchase Agreement", `Dated ${longDate(d.originalContractDate)}, together with any amendments or addenda thereto`],
      ["Purchase Price", `${money(d.originalPrice)} (under the Purchase Agreement)`],
      ["Assignment Fee", money(d.assignmentFee)],
      ["Assignee Deposit", `${money(d.assigneeDeposit)}, non-refundable except as stated in Section 5, due within ${d.depositDays} business day${d.depositDays === 1 ? "" : "s"}`],
      ["Closing Date", `On or before ${longDate(d.closingDate)}`],
      ["Closing Agent", d.titleCompany],
    ],
    sections,
    initialsRoles: ["Assignor", "Assignee"],
  };
}
