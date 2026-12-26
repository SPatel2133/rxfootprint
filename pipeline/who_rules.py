"""Deterministic screens for supplied evidence. No site or product certification.

WHO 2024 Tables 2, 4 and 5, §§3.1–3.3 and Annex 5. Inputs are one API at
one outlet at peak discharge. Sampling quality, Table 3 controls and independent
audit of all production stages must still be established separately.
"""

from dataclasses import dataclass
from decimal import Decimal

from .reference_data import ALIASES, WHO_PNEC

PROCESSES = {"formulation", "chemical_synthesis", "fermentation"}


def _number(value, *, positive=False):
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise TypeError("Expected an int, float or Decimal")
    number = Decimal(str(value))
    if not number.is_finite() or number < 0 or (positive and not number):
        raise ValueError("Expected a finite concentration, mass or volume in range")
    return number


def _fraction(value):
    value = _number(value)
    if value > 1:
        raise ValueError("Use a fraction from 0 to 1")
    return value


@dataclass(frozen=True)
class EffluentResult:
    status: str
    reason: str
    res_limit_ng_l: int
    eco_limit_ng_l: int
    resistance_factor: int
    ecological_factor: int
    resistance_below: bool
    ecological_below: bool
    defaulted_endpoints: tuple

    @property
    def passed(self):
        return self.status == "pass"


def evaluate_effluent(
    ingredient,
    concentration_ng_l,
    *,
    level,
    process,
    method,
    loq_ng_l=None,
    destination="inland",
    treatment="in_house",
    sample_point="outlet",
    reaction_efficiency=1,
    documented_efficiency=False,
    treatment_removal_credited=False,
):
    """Assess effluent before environmental dilution, never a receiving-water sample.

    For municipal treatment, 'before_wwtp' is the manufacturer's discharge
    and 'outlet' is the municipal outlet. For ECM in chemical synthesis the
    caller supplies the assumed reaction efficiency as a fraction. No dilution
    credit is assigned on land where there is no receiving water body.
    """
    if level not in {"good", "stringent"} or process not in PROCESSES or method not in {"ECM", "ECA"}:
        raise ValueError("Unknown assessment level, process or method")
    if destination not in {"inland", "sea", "land", "horticulture"}:
        raise ValueError("Unknown discharge destination")
    if treatment not in {"in_house", "industrial_cetp", "municipal"}:
        raise ValueError("Unknown treatment route")
    if sample_point not in {"outlet", "before_wwtp"} or (
        sample_point == "before_wwtp" and treatment != "municipal"
    ):
        raise ValueError("Invalid sampling point for this treatment route")
    if not isinstance(documented_efficiency, bool) or not isinstance(treatment_removal_credited, bool):
        raise TypeError("Efficiency documentation and treatment removal flags must be boolean")
    ec = _number(concentration_ng_l)
    loq = None if loq_ng_l is None else _number(loq_ng_l, positive=True)
    efficiency = _fraction(reaction_efficiency)
    name = ingredient.strip().lower()
    name = ALIASES.get(name, name)
    # Require a reviewed name, so a typo cannot silently receive a default.
    res, eco = WHO_PNEC[name]
    defaults = tuple(k for k, v in (("resistance", res), ("ecology", eco)) if v is None)
    res = res or 50  # Box 3
    eco = eco or res  # Box 4
    stringent = level == "stringent"
    land = destination in {"land", "horticulture"}
    factor = 1 if land else 100 if destination == "sea" else 10
    if treatment == "municipal" and sample_point == "before_wwtp" and not stringent and not land:
        factor *= 10
    resistance_factor = 1 if stringent else factor
    res_ok = ec < res * resistance_factor
    eco_ok = ec < eco * factor

    def result(status, reason):
        return EffluentResult(status, reason, res, eco, resistance_factor, factor, res_ok, eco_ok, defaults)

    if treatment == "municipal" and sample_point != "before_wwtp" and (stringent or method == "ECM"):
        return result("insufficient_evidence", "Pre-municipal evidence required")
    if method == "ECM":
        if stringent or process == "fermentation" or land or treatment_removal_credited:
            return result("insufficient_evidence", "Chemical analysis required")
        if process == "chemical_synthesis" and efficiency < 1 and not documented_efficiency:
            return result("insufficient_evidence", "Unverified reaction efficiency")
    else:
        # Annex 5 limits apply to the analytical method on undiluted effluent.
        # The ecological LOQ ceiling remains 10× even for marine discharges.
        if loq is None or (loq >= res if stringent else loq > 10 * res) or loq > 10 * eco:
            return result("insufficient_evidence", "Missing or insufficient analytical sensitivity")
        if ec < loq and (loq > res * resistance_factor or loq > eco * factor):
            return result("insufficient_evidence", "Below-LOQ result cannot resolve the limit")
    if not res_ok or not eco_ok:
        return result("improve", "One or more concentration limits reached or exceeded")
    return result("pass", "Both assessed endpoints below their limits")


def evaluate_solids(process, disposal, *, verified, removal_fraction=None):
    """Table 4. Verification covers operating records, internal audit and validation."""
    if process not in PROCESSES:
        raise ValueError("Unknown process")
    if disposal in {"incineration", "secure_landfill"}:
        return verified is True
    if disposal not in {"hydrothermal", "chemical", "enzymatic"} or removal_fraction is None:
        return False
    minimum = Decimal("0.99") if process == "fermentation" else Decimal("0.80")
    return verified is True and _fraction(removal_fraction) >= minimum


def evaluate_zld(destination, *, contained_until_removed, verified):
    """Table 5. Solids still require their own Table 4 assessment."""
    return destination == "internal_reuse" and contained_until_removed is True and verified is True


def amria_industry_rq(
    *,
    loss_to_water_g,
    site_l,
    receiving_l,
    pnec_ng_l,
    municipal_l=0,
    onsite_removal=0,
    municipal_removal=0,
):
    """Annex C industry-only PEC/PNEC. Use a common daily basis and removal fractions.

    Municipal water contributes volume but patient-use mass is a separate RQ.
    Keep full precision for comparison with 1. Round only for display.
    """
    loss = _number(loss_to_water_g)
    volume = _number(site_l, positive=True) + _number(municipal_l) + _number(receiving_l)
    mass_ng = loss * (1 - _fraction(onsite_removal)) * (1 - _fraction(municipal_removal)) * 10**9
    return mass_ng / volume / _number(pnec_ng_l, positive=True)
