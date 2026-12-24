/** GST state and union territory codes: the first two digits of every GSTIN. */

export interface GstState {
  readonly code: string;
  readonly name: string;
  /** Union territories without a legislature, where the state half of the tax is UTGST. */
  readonly utgst: boolean;
}

const state = (code: string, name: string, utgst = false): GstState => ({ code, name, utgst });

/** Implements GST-ID-02 (docs/compliance/gst.md). NEEDS CA REVIEW. */
export const GST_STATES: readonly GstState[] = [
  state("01", "Jammu and Kashmir"),
  state("02", "Himachal Pradesh"),
  state("03", "Punjab"),
  state("04", "Chandigarh", true),
  state("05", "Uttarakhand"),
  state("06", "Haryana"),
  state("07", "Delhi"),
  state("08", "Rajasthan"),
  state("09", "Uttar Pradesh"),
  state("10", "Bihar"),
  state("11", "Sikkim"),
  state("12", "Arunachal Pradesh"),
  state("13", "Nagaland"),
  state("14", "Manipur"),
  state("15", "Mizoram"),
  state("16", "Tripura"),
  state("17", "Meghalaya"),
  state("18", "Assam"),
  state("19", "West Bengal"),
  state("20", "Jharkhand"),
  state("21", "Odisha"),
  state("22", "Chhattisgarh"),
  state("23", "Madhya Pradesh"),
  state("24", "Gujarat"),
  state("26", "Dadra and Nagar Haveli and Daman and Diu", true),
  state("27", "Maharashtra"),
  state("29", "Karnataka"),
  state("30", "Goa"),
  state("31", "Lakshadweep", true),
  state("32", "Kerala"),
  state("33", "Tamil Nadu"),
  state("34", "Puducherry"),
  state("35", "Andaman and Nicobar Islands", true),
  state("36", "Telangana"),
  state("37", "Andhra Pradesh"),
  state("38", "Ladakh", true),
  state("97", "Other Territory", true),
];

const BY_CODE = new Map(GST_STATES.map((s) => [s.code, s]));

/** Looks up a state by its two-digit code. */
export function gstState(code: string): GstState | undefined {
  return BY_CODE.get(code);
}
