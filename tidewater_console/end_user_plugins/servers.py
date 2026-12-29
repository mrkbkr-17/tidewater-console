"""Servers, from Amazon EC2."""

from .shape import EndUserPlugin, owners

PLUGIN = EndUserPlugin("server", "Servers", "People see which servers they can use.", "ec2", "Amazon EC2",
                       (owners("Show who owns each server"),), from_start=True)
