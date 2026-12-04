// Contains the list of types with their storage types, possible widgets, default widgets,
// and defaults for all widget settings
// The names of widgets are used, instead of the actual classes needed, in order to limit
// the spread of dependencies.  See ./UserTypeImpl for actual classes.
import { isRtlInterface } from "app/client/lib/localization";

/**
 * The Persian layer's default alignment is a reading-direction choice: text and choices read from
 * the right, numbers and dates sit centred. In a left-to-right interface (English documents and
 * the upstream browser tests) keep the original upstream defaults instead, so a column's alignment
 * does not change just because this build ships a Persian layer.
 */
const rtlDefault = (rtl: string, ltr: string) =>
  (typeof document !== "undefined" && isRtlInterface()) ? rtl : ltr;

export const typeDefs: any = {
  // TODO : translate labels (can not use classic makeT function)
  Any: {
    label: "Any",
    icon: "FieldAny",
    widgets: {
      TextBox: {
        cons: "TextBox",
        editCons: "TextEditor",
        icon: "FieldTextbox",
        options: {
          alignment: rtlDefault("right", "left"),
          wrap: undefined,
        },
      },
    },
    default: "TextBox",
  },
  Text: {
    label: "Text",
    icon: "FieldText",
    widgets: {
      TextBox: {
        cons: "TextBox",
        editCons: "TextEditor",
        icon: "FieldTextbox",
        options: {
          alignment: rtlDefault("right", "left"),
          wrap: undefined,
        },
      },
      Markdown: {
        cons: "MarkdownTextBox",
        editCons: "TextEditor",
        icon: "FieldMarkdown",
        options: {
          alignment: rtlDefault("right", "left"),
          wrap: undefined,
        },
      },
      HyperLink: {
        cons: "HyperLinkTextBox",
        editCons: "HyperLinkEditor",
        icon: "FieldLink",
        options: {
          alignment: rtlDefault("right", "left"),
          wrap: undefined,
        },
      },
    },
    default: "TextBox",
  },
  Numeric: {
    label: "Numeric",
    icon: "FieldNumeric",
    widgets: {
      TextBox: {
        cons: "NumericTextBox",
        editCons: "NumericEditor",
        icon: "FieldTextbox",
        options: {
          alignment: rtlDefault("center", "right"),
          wrap: undefined,
          decimals: undefined,
          maxDecimals: undefined,
          numMode: undefined,
          numSign: undefined,
          currency: undefined,
        },
      },
      Spinner: {
        cons: "Spinner",
        editCons: "NumericEditor",
        icon: "FieldSpinner",
        options: {
          alignment: rtlDefault("center", "right"),
          wrap: undefined,
          decimals: undefined,
          maxDecimals: undefined,
          numMode: undefined,
          numSign: undefined,
          currency: undefined,
        },
      },
    },
    default: "TextBox",
  },
  Int: {
    label: "Integer",
    icon: "FieldInteger",
    widgets: {
      TextBox: {
        cons: "NumericTextBox",
        editCons: "TextEditor",
        icon: "FieldTextbox",
        options: {
          decimals: 0,
          alignment: rtlDefault("center", "right"),
          wrap: undefined,
          maxDecimals: undefined,
          numMode: undefined,
          numSign: undefined,
          currency: undefined,
        },
      },
      Spinner: {
        cons: "Spinner",
        editCons: "TextEditor",
        icon: "FieldSpinner",
        options: {
          decimals: 0,
          alignment: rtlDefault("center", "right"),
          wrap: undefined,
          maxDecimals: undefined,
          numMode: undefined,
          numSign: undefined,
          currency: undefined,
        },
      },
    },
    default: "TextBox",
  },
  Bool: {
    label: "Toggle",
    icon: "FieldToggle",
    widgets: {
      TextBox: {
        cons: "TextBox",
        formCons: "Switch",
        editCons: "TextEditor",
        icon: "FieldTextbox",
        options: {
          alignment: "center",
          wrap: undefined,
        },
      },
      CheckBox: {
        cons: "CheckBox",
        editCons: "CheckBoxEditor",
        icon: "FieldCheckbox",
        options: {},
      },
      Switch: {
        cons: "Switch",
        editCons: "CheckBoxEditor",
        icon: "FieldSwitcher",
        options: {},
      },
    },
    default: "CheckBox",
  },
  Date: {
    label: "Date",
    icon: "FieldDate",
    widgets: {
      TextBox: {
        cons: "DateTextBox",
        editCons: "DateEditor",
        icon: "FieldTextbox",
        options: {
          dateFormat: "YYYY-MM-DD",
          isCustomDateFormat: false,
          alignment: rtlDefault("center", "left"),
          // null means "follow the document language"; true/false pin the calendar for this column.
          jalali: null,
        },
      },
    },
    default: "TextBox",
  },
  DateTime: {
    label: "DateTime",
    icon: "FieldDateTime",
    widgets: {
      TextBox: {
        cons: "DateTimeTextBox",
        editCons: "DateTimeEditor",
        icon: "FieldTextbox",
        options: {
          dateFormat: "YYYY-MM-DD",   // Default to ISO standard: https://xkcd.com/1179/
          timeFormat: "h:mma",
          isCustomDateFormat: false,
          isCustomTimeFormat: false,
          alignment: rtlDefault("center", "left"),
          jalali: null,               // See the Date widget above.
        },
      },
    },
    default: "TextBox",
  },
  Time: {
    label: "Time",
    icon: "Clock",
    widgets: {
      TextBox: {
        cons: "TimeTextBox",
        editCons: "TimeEditor",
        icon: "FieldTextbox",
        options: {
          timeFormat: "HH:mm",
          alignment: rtlDefault("center", "left"),
          jalali: null,               // See the Date widget above.
        },
      },
    },
    default: "TextBox",
  },
  Choice: {
    label: "Choice",
    icon: "FieldChoice",
    widgets: {
      TextBox: {
        cons: "ChoiceTextBox",
        editCons: "ChoiceEditor",
        icon: "FieldTextbox",
        options: {
          alignment: rtlDefault("right", "left"),
          wrap: undefined,
          choices: undefined,
          choiceOptions: undefined,
        },
      },
    },
    default: "TextBox",
  },
  ChoiceList: {
    label: "Choice List",
    icon: "FieldChoice",
    widgets: {
      TextBox: {
        cons: "ChoiceListCell",
        editCons: "ChoiceListEditor",
        icon: "FieldTextbox",
        options: {
          alignment: rtlDefault("right", "left"),
          wrap: undefined,
          choices: undefined,
          choiceOptions: undefined,
        },
      },
    },
    default: "TextBox",
  },
  Ref: {
    label: "Reference",
    icon: "FieldReference",
    widgets: {
      Reference: {
        cons: "Reference",
        editCons: "ReferenceEditor",
        icon: "FieldReference",
        options: {
          alignment: "left",
          wrap: undefined,
        },
      },
    },
    default: "Reference",
  },
  RefList: {
    label: "Reference List",
    icon: "FieldReference",
    widgets: {
      Reference: {
        cons: "ReferenceList",
        editCons: "ReferenceListEditor",
        icon: "FieldReference",
        options: {
          alignment: "left",
          wrap: undefined,
        },
      },
    },
    default: "Reference",
  },
  Attachments: {
    label: "Attachment",
    icon: "FieldAttachment",
    widgets: {
      Attachments: {
        cons: "AttachmentsWidget",
        editCons: "AttachmentsEditor",
        icon: "FieldAttachment",
        options: {
          height: "36",
        },
      },
    },
    default: "Attachments",
  },
};

// Extract widgets type to a type from the json above
export type WidgetType = "TextBox" | "Markdown" | "HyperLink" | "Spinner" |
  "CheckBox" | "Switch" | "Reference" | "Attachments";
