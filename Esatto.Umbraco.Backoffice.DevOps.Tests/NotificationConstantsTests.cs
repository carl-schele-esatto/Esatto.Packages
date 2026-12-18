using System.Reflection;
using Xunit;

namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

public class NotificationConstantsTests
{
    [Fact]
    public void The_list_holds_every_event_constant_once_in_the_order_they_are_declared()
    {
        var declared = typeof(NotificationEvents).GetFields(BindingFlags.Public | BindingFlags.Static)
            .Where(field => field.IsLiteral)
            .Select(field => (string)field.GetRawConstantValue()!)
            .ToList();

        Assert.Equal(declared, NotificationEvents.All);
        Assert.Equal(12, NotificationEvents.All.Count);
        Assert.Equal(NotificationEvents.All.Count, NotificationEvents.All.Distinct().Count());
    }

    [Fact]
    public void The_agent_events_come_after_the_card_events_and_keep_their_names_because_they_are_stored()
    {
        Assert.Equal(
            ["AgentReadyOnTest", "AgentLive", "AgentNeedsChanges", "AgentFailed", "AgentApproved"],
            NotificationEvents.All.Skip(7).ToArray());
    }

    [Fact]
    public void A_key_is_its_own_name_because_it_is_stored_and_sent_over_the_API()
    {
        foreach (var field in typeof(NotificationEvents).GetFields(BindingFlags.Public | BindingFlags.Static).Where(field => field.IsLiteral))
            Assert.Equal(field.Name, field.GetRawConstantValue());
    }

    [Theory]
    [InlineData("TicketCreated", true)]
    [InlineData("TicketDeleted", true)]
    [InlineData("ticketcreated", false)]
    [InlineData("Nope", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void Only_a_listed_key_is_known(string? key, bool known) => Assert.Equal(known, NotificationEvents.IsKnown(key));

    [Fact]
    public void The_keys_fit_the_key_column()
    {
        Assert.All(NotificationEvents.All, key => Assert.True(key.Length <= NotificationConstants.EventKeyMaxLength));
    }

    [Fact]
    public void A_full_list_of_the_longest_addresses_fits_the_recipients_column()
    {
        var longest = NotificationConstants.MaxRecipients * NotificationConstants.AddressMaxLength + (NotificationConstants.MaxRecipients - 1);

        Assert.True(longest <= NotificationConstants.RecipientsStorageMaxLength);
    }

    [Fact]
    public void The_states_are_the_four_stored_words()
    {
        Assert.Equal(["Pending", "Sending", "Sent", "Failed"], new[] { NotificationStates.Pending, NotificationStates.Sending, NotificationStates.Sent, NotificationStates.Failed });
    }
}
