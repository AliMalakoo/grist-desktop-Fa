# -*- coding: utf-8 -*-
"""
Functions for the Jalali (هجری شمسی, Persian solar) calendar.

Grist stores every date as a Gregorian timestamp, and that does not change here: these functions
read a Gregorian date and answer in Jalali terms, or take Jalali parts and return the Gregorian
date they name. A document written in Persian can therefore group, label and bound its dates by the
calendar its reader uses, while the values underneath stay the ones the engine, formulas and
exports already understand.

The conversion is the 33-year cycle of the Persian mathematical calendar, the same one
jalaali-js implements and the same one app/common/jalali.ts uses on the client, so a date shown in
the grid and the same date taken apart by a formula always agree.

The week starts on Saturday (شنبه), as it does in Iran and Afghanistan, and month and day names are
returned in Persian: these functions exist for documents that are read in Persian.
"""
import datetime

from .date import _make_date, _make_datetime

# pylint: disable=no-member


# Break points of the 33-year leap cycle, as in jalaali-js. The list bounds the years that can be
# converted: below the first or at/after the last, the leap-year rule is not defined.
_BREAKS = (
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
    1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178,
)

_MONTHS = (
    u'فروردین', u'اردیبهشت', u'خرداد', u'تیر', u'مرداد', u'شهریور',
    u'مهر', u'آبان', u'آذر', u'دی', u'بهمن', u'اسفند',
)

_MONTHS_SHORT = (
    u'فرو', u'ارد', u'خرد', u'تی', u'مور', u'شهر',
    u'مهر', u'آبا', u'آذر', u'دی', u'بهم', u'اسف',
)

# Weekdays in the Jalali order: the week opens on Saturday.
_WEEKDAYS = (
    u'شنبه', u'یکشنبه', u'دوشنبه', u'سه‌شنبه', u'چهارشنبه', u'پنجشنبه', u'جمعه',
)

_WEEKDAYS_SHORT = (u'ش', u'ی', u'د', u'س', u'چ', u'پ', u'ج')


def _truncdiv(a, b):
  """Division truncated toward zero, as the ported arithmetic expects (Python floors instead)."""
  q = abs(a) // abs(b)
  return q if (a < 0) == (b < 0) else -q


def _truncmod(a, b):
  """The remainder that goes with _truncdiv."""
  return a - _truncdiv(a, b) * b


def _jal_cal(jy, with_leap=True):
  """
  Where the Jalali year `jy` begins, and whether it is a leap year. Returns
  (years since the last leap year, Gregorian year of 1 Farvardin, day of March that Nowruz falls
  on); the first of the three is 0 unless `with_leap` is asked for.
  """
  gy = jy + 621
  leap_j = -14
  jp = _BREAKS[0]
  if jy < jp or jy >= _BREAKS[-1]:
    raise ValueError('Unsupported Jalali year: %r' % (jy,))

  jump = 0
  for jm in _BREAKS[1:]:
    jump = jm - jp
    if jy < jm:
      break
    leap_j += _truncdiv(jump, 33) * 8 + _truncdiv(_truncmod(jump, 33), 4)
    jp = jm
  n = jy - jp

  # Leap years from 621 AD to the start of jy, in the Persian calendar...
  leap_j += _truncdiv(n, 33) * 8 + _truncdiv(_truncmod(n, 33) + 3, 4)
  if _truncmod(jump, 33) == 4 and jump - n == 4:
    leap_j += 1
  # ...and in the Gregorian one, up to the year gy.
  leap_g = _truncdiv(gy, 4) - _truncdiv((_truncdiv(gy, 100) + 1) * 3, 4) - 150
  march = 20 + leap_j - leap_g
  if not with_leap:
    return (0, gy, march)

  if jump - n < 6:
    n = n - jump + _truncdiv(jump + 4, 33) * 33
  leap = _truncmod(_truncmod(n + 1, 33) - 1, 4)
  if leap == -1:
    leap = 4
  return (leap, gy, march)


def _gregorian_to_jdn(gy, gm, gd):
  """Proleptic Gregorian date to Julian day number."""
  d = (_truncdiv((gy + _truncdiv(gm - 8, 6) + 100100) * 1461, 4) +
       _truncdiv(153 * _truncmod(gm + 9, 12) + 2, 5) + gd - 34840408)
  return d - _truncdiv(_truncdiv(gy + 100100 + _truncdiv(gm - 8, 6), 100) * 3, 4) + 752


def _jdn_to_gregorian(jdn):
  """Julian day number to the proleptic Gregorian date it names."""
  j = 4 * jdn + 139361631
  j = j + _truncdiv(_truncdiv(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908
  i = _truncdiv(_truncmod(j, 1461), 4) * 5 + 308
  gd = _truncdiv(_truncmod(i, 153), 5) + 1
  gm = _truncmod(_truncdiv(i, 153), 12) + 1
  gy = _truncdiv(j, 1461) - 100100 + _truncdiv(8 - gm, 6)
  return (gy, gm, gd)


def _jalali_to_jdn(jy, jm, jd):
  (_, gy, march) = _jal_cal(jy, False)
  return _gregorian_to_jdn(gy, 3, march) + (jm - 1) * 31 - _truncdiv(jm, 7) * (jm - 7) + jd - 1


def _jdn_to_jalali(jdn):
  (gy, _, _) = _jdn_to_gregorian(jdn)
  jy = gy - 621
  (leap, _, march) = _jal_cal(jy)
  k = jdn - _gregorian_to_jdn(gy, 3, march)
  if k >= 0:
    if k <= 185:
      return (jy, 1 + _truncdiv(k, 31), _truncmod(k, 31) + 1)
    k -= 186
  else:
    jy -= 1
    k += 179
    if leap == 1:
      k += 1
  return (jy, 7 + _truncdiv(k, 30), _truncmod(k, 30) + 1)


def _to_jalali(value):
  """The Jalali (year, month, day) of a Grist date value, read as YEAR() and friends read it."""
  d = _make_datetime(value)
  return _jdn_to_jalali(_gregorian_to_jdn(d.year, d.month, d.day))


def _to_gregorian(jy, jm, jd):
  (gy, gm, gd) = _jdn_to_gregorian(_jalali_to_jdn(int(jy), int(jm), int(jd)))
  return datetime.date(gy, gm, gd)


def _is_leap(jy):
  return _jal_cal(jy)[0] == 0


def _month_length(jy, jm):
  if jm <= 6:
    return 31
  if jm <= 11:
    return 30
  return 30 if _is_leap(jy) else 29


def _day_of_year(jy, jm, jd):
  return (jm - 1) * 31 - _truncdiv(jm, 7) * (jm - 7) + jd


def _weekday_index(value):
  """The weekday of a date, counted the way the Jalali week is: 0 = Saturday ... 6 = Friday."""
  d = _make_datetime(value)
  return (d.weekday() + 2) % 7


def JYEAR(date):
  """
  Returns the year of a date in the Jalali (Persian solar) calendar, as an integer.

  >>> JYEAR(datetime.date(2026, 2, 15))
  1404
  >>> JYEAR("3/20/2026")
  1404
  >>> JYEAR(datetime.date(2026, 3, 21))
  1405
  """
  return _to_jalali(date)[0]


def JMONTH(date):
  """
  Returns the month of a date in the Jalali calendar, from 1 (فروردین) to 12 (اسفند).

  >>> JMONTH(datetime.date(2026, 2, 15))
  11
  >>> JMONTH("3/20/2026")
  12
  >>> JMONTH(datetime.date(2026, 3, 21))
  1
  """
  return _to_jalali(date)[1]


def JDAY(date):
  """
  Returns the day of the Jalali month, as an integer from 1 to 31.

  >>> JDAY(datetime.date(2026, 2, 15))
  26
  >>> JDAY("3/20/2026")
  29
  >>> JDAY(datetime.date(2026, 3, 21))
  1
  """
  return _to_jalali(date)[2]


def JQUARTER(date):
  """
  Returns the quarter of the Jalali year, from 1 to 4. The quarters start on 1 Farvardin, 1 Tir,
  1 Mehr and 1 Dey, so they do not line up with the Gregorian ones.

  >>> JQUARTER(datetime.date(2026, 3, 21))
  1
  >>> JQUARTER(datetime.date(2026, 6, 22))
  2
  >>> JQUARTER(datetime.date(2026, 2, 15))
  4
  """
  return (_to_jalali(date)[1] - 1) // 3 + 1


def JWEEKNUM(date):
  """
  Returns the week of the Jalali year, counting weeks from Saturday and the week that holds
  1 Farvardin as week 1.

  >>> JWEEKNUM(datetime.date(2026, 3, 21))
  1
  >>> JWEEKNUM(datetime.date(2026, 3, 27))
  1
  >>> JWEEKNUM(datetime.date(2026, 3, 28))
  2
  """
  (jy, jm, jd) = _to_jalali(date)
  first_day_weekday = _weekday_index(_to_gregorian(jy, 1, 1))
  return (_day_of_year(jy, jm, jd) + first_day_weekday - 1) // 7 + 1


def JMONTHNAME(date, abbr=False):
  """
  Returns the name of the Jalali month in Persian. With abbr=True, a short form.

  >>> JMONTHNAME(datetime.date(2026, 2, 15))
  'بهمن'
  >>> JMONTHNAME(datetime.date(2026, 3, 21))
  'فروردین'
  >>> JMONTHNAME(datetime.date(2026, 3, 21), True)
  'فرو'
  """
  names = _MONTHS_SHORT if abbr else _MONTHS
  return names[_to_jalali(date)[1] - 1]


def JWEEKDAYNAME(date, abbr=False):
  """
  Returns the name of the weekday in Persian. With abbr=True, the one-letter form the calendar
  column headings use.

  >>> JWEEKDAYNAME(datetime.date(2026, 3, 21))
  'شنبه'
  >>> JWEEKDAYNAME(datetime.date(2026, 3, 22))
  'یکشنبه'
  >>> JWEEKDAYNAME(datetime.date(2026, 3, 27), True)
  'ج'
  """
  names = _WEEKDAYS_SHORT if abbr else _WEEKDAYS
  return names[_weekday_index(date)]


def JWEEKDAY(date):
  """
  Returns the day of the week in the Jalali week, from 1 (شنبه, Saturday) to 7 (جمعه, Friday).

  >>> JWEEKDAY(datetime.date(2026, 3, 21))
  1
  >>> JWEEKDAY(datetime.date(2026, 3, 26))
  6
  >>> JWEEKDAY(datetime.date(2026, 3, 27))
  7
  """
  return _weekday_index(date) + 1


def JDATEDIF(start_date, end_date, unit='D'):
  """
  Counts the whole Jalali years, months or days between two dates, the way DATEDIF() counts
  Gregorian ones. Unit is "Y", "M" or "D".

  >>> JDATEDIF(JDATE(1404, 1, 1), JDATE(1405, 1, 1), "D")
  365
  >>> JDATEDIF(JDATE(1404, 1, 1), JDATE(1405, 1, 1), "Y")
  1
  >>> JDATEDIF(JDATE(1404, 11, 26), JDATE(1405, 1, 5), "M")
  1
  >>> JDATEDIF(JDATE(1405, 1, 5), JDATE(1404, 11, 26), "M")
  -2
  """
  start_date = _make_date(start_date)
  end_date = _make_date(end_date)
  if unit == 'D':
    return (end_date - start_date).days
  (sy, sm, sd) = _to_jalali(start_date)
  (ey, em, ed) = _to_jalali(end_date)
  if unit == 'M':
    months = (ey - sy) * 12 + (em - sm)
    return months - (0 if sd <= ed else 1)
  elif unit == 'Y':
    years = ey - sy
    return years - (0 if (sm, sd) <= (em, ed) else 1)
  else:
    raise ValueError('Invalid unit %s' % (unit,))


def JDATE(jy, jm, jd):
  """
  Returns the `datetime.date` that the given Jalali date names -- the Jalali counterpart of the
  DATE() function, for building a date out of Jalali parts.

  >>> JDATE(1405, 1, 1)
  datetime.date(2026, 3, 21)
  >>> JDATE(1404, 12, 29)
  datetime.date(2026, 3, 20)
  >>> JDATE(1403, 12, 30)
  datetime.date(2025, 3, 20)
  >>> JYEAR(JDATE(1403, 7, 8)), JMONTH(JDATE(1403, 7, 8)), JDAY(JDATE(1403, 7, 8))
  (1403, 7, 8)
  """
  return _to_gregorian(jy, jm, jd)


def JSTARTOFYEAR(date):
  """
  Returns the date of 1 Farvardin of the Jalali year the given date falls in.

  >>> JSTARTOFYEAR(datetime.date(2026, 2, 15))
  datetime.date(2025, 3, 21)
  >>> JSTARTOFYEAR(datetime.date(2026, 3, 21))
  datetime.date(2026, 3, 21)
  """
  return _to_gregorian(_to_jalali(date)[0], 1, 1)


def JENDOFYEAR(date):
  """
  Returns the date of the last day of the Jalali year the given date falls in: 29 Esfand, or 30 in
  a leap year.

  >>> JENDOFYEAR(datetime.date(2026, 2, 15))
  datetime.date(2026, 3, 20)
  >>> JENDOFYEAR(datetime.date(2025, 6, 1))
  datetime.date(2026, 3, 20)
  """
  jy = _to_jalali(date)[0]
  return _to_gregorian(jy, 12, _month_length(jy, 12))


def JSTARTOFQUARTER(date):
  """
  Returns the first day of the Jalali quarter the given date falls in.

  >>> JSTARTOFQUARTER(datetime.date(2026, 2, 15))
  datetime.date(2025, 12, 22)
  >>> JSTARTOFQUARTER(datetime.date(2026, 6, 22))
  datetime.date(2026, 6, 22)
  """
  (jy, jm, _) = _to_jalali(date)
  return _to_gregorian(jy, ((jm - 1) // 3) * 3 + 1, 1)


def JENDOFQUARTER(date):
  """
  Returns the last day of the Jalali quarter the given date falls in.

  >>> JENDOFQUARTER(datetime.date(2026, 2, 15))
  datetime.date(2026, 3, 20)
  >>> JENDOFQUARTER(datetime.date(2026, 6, 22))
  datetime.date(2026, 9, 22)
  """
  (jy, jm, _) = _to_jalali(date)
  last_month = ((jm - 1) // 3) * 3 + 3
  return _to_gregorian(jy, last_month, _month_length(jy, last_month))


def JSTARTOFMONTH(date):
  """
  Returns the first day of the Jalali month the given date falls in.

  >>> JSTARTOFMONTH(datetime.date(2026, 2, 15))
  datetime.date(2026, 1, 21)
  >>> JSTARTOFMONTH(datetime.date(2026, 3, 21))
  datetime.date(2026, 3, 21)
  """
  (jy, jm, _) = _to_jalali(date)
  return _to_gregorian(jy, jm, 1)


def JENDOFMONTH(date):
  """
  Returns the last day of the Jalali month the given date falls in. The first six months have 31
  days, the next five 30, and Esfand 29 -- or 30 in a leap year.

  >>> JENDOFMONTH(datetime.date(2026, 2, 15))
  datetime.date(2026, 2, 19)
  >>> JENDOFMONTH(datetime.date(2026, 3, 1))
  datetime.date(2026, 3, 20)
  >>> JENDOFMONTH(datetime.date(2026, 6, 22))
  datetime.date(2026, 7, 22)
  """
  (jy, jm, _) = _to_jalali(date)
  return _to_gregorian(jy, jm, _month_length(jy, jm))


def JSTARTOFWEEK(date):
  """
  Returns the Saturday that opens the week the given date falls in.

  >>> JSTARTOFWEEK(datetime.date(2026, 3, 21))
  datetime.date(2026, 3, 21)
  >>> JSTARTOFWEEK(datetime.date(2026, 3, 27))
  datetime.date(2026, 3, 21)
  """
  d = _make_datetime(date).date()
  return d - datetime.timedelta(days=_weekday_index(d))


def JENDOFWEEK(date):
  """
  Returns the Friday that closes the week the given date falls in.

  >>> JENDOFWEEK(datetime.date(2026, 3, 21))
  datetime.date(2026, 3, 27)
  >>> JENDOFWEEK(datetime.date(2026, 3, 27))
  datetime.date(2026, 3, 27)
  """
  d = _make_datetime(date).date()
  return d + datetime.timedelta(days=6 - _weekday_index(d))


def JISLEAPYEAR(date):
  """
  Returns whether the Jalali year the given date falls in is a leap year (one with a 30-day
  Esfand).

  >>> JISLEAPYEAR(datetime.date(2025, 3, 20))
  True
  >>> JISLEAPYEAR(datetime.date(2026, 2, 15))
  False
  """
  return _is_leap(_to_jalali(date)[0])
