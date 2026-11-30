"""
Test that Time (ساعت) columns produce correct types and arithmetic as seen by other formulas.

Storage is seconds since midnight, not wrapped at 24h. Formulas see a GristTime (a float
subclass) with arithmetic pinned to minutes, and Time - Time yields minutes as a plain number.
"""
import datetime
import testutil
import test_engine
import moment

def DT(year, month, day, hour=0, minute=0):
  return moment.dt_to_ts(datetime.datetime(year, month, day, hour, minute), moment.Zone('UTC'))

class TestTimeTypes(test_engine.EngineTestCase):
  def test_time_types(self):
    self.load_sample(testutil.parse_test_sample({
      "SCHEMA": [
        [1, "Test", [
          [1, "TimeCol",      "Time",    False],
          [2, "TimeColType",  "Any",     True, "type($TimeCol).__name__"],
          [3, "PlusMinutes",  "Numeric", True, "IFERROR($TimeCol + 30, None)"],
          [4, "MinusMinutes", "Numeric", True, "IFERROR($TimeCol - 15, None)"],
          [5, "DiffMinutes",  "Numeric", True, "IFERROR($TimeCol - TIME(0, 0), None)"],
          [6, "PlusTime",     "Time",    True, "IFERROR($TimeCol + $TimeCol, None)"],
          [7, "FromString",   "Time",    True, "IFERROR('14:30', None)"],
          [8, "FromMeridiem", "Time",    True, "IFERROR('2:30 ب.ظ', None)"],
          [9, "StringType",   "Any",     True, "str($TimeCol)"],
        ]]
      ],
      "DATA": {
        "Test": [
          ["id",  "TimeCol"],
          [   1,  52200],      # 14:30
          [   2,  95400],      # 26:30, hours may exceed 23
          [   3,  None],
          [   4,  "n/a"],
        ]
      }
    }))

    self.apply_user_action(["CreateViewSection", 1, 0, "record", [1], None])
    self.assertTableData('Test', rows="all",
        cols="subset",
        data=[
      ["id",  "TimeCol", "TimeColType", "PlusMinutes", "MinusMinutes", "DiffMinutes",
              "PlusTime", "FromString", "FromMeridiem", "StringType"],
      [   1,  52200,    "GristTime", 54000,  51300, 870,   104400, 52200, 52200, "14:30"],
      [   2,  95400,    "GristTime", 97200,  94500, 1590,  190800, 52200, 52200, "26:30"],
      [   3,  None,     "NoneType",  None,   None,  None,  None,   52200, 52200, "None"],
      [   4,  "n/a",    "AltText",   None,   None,  None,  None,   52200, 52200, "n/a"],
    ])

  def test_time_conversions(self):
    ts = DT(2025, 11, 30, 13, 30)
    self.load_sample(testutil.parse_test_sample({
      "SCHEMA": [
        [1, "Test", [
          [1, "TimeCol",      "Time",        False],
          [2, "DateTimeCol",  "DateTime:UTC", False],
          [3, "FromDateTime", "Time",        True, "IFERROR($DateTimeCol, None)"],
        ]]
      ],
      "DATA": {
        "Test": [
          ["id",  "TimeCol",  "DateTimeCol"],
          [   1,  None,       ts],
        ]
      }
    }))

    self.assertTableData('Test', cols="subset",
        data=[
      ["id",  "TimeCol", "FromDateTime"],
      [   1,  None,  13 * 3600 + 30 * 60],
    ])
