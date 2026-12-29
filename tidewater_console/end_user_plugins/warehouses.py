"""Warehouses, from Amazon Redshift."""

from .shape import EndUserPlugin, owners

PLUGIN = EndUserPlugin("warehouse", "Warehouses", "People see which warehouses they can use.", "redshift", "Amazon Redshift",
                       (owners("Show who owns each warehouse"),), from_start=True)
